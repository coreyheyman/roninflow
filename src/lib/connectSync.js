// Merges round-trip trades from the connector inbox (connect.js on the server) into the journal.
// Each journal trade remembers its connector record in `connId`; your tags, notes, ratings, reviews and
// screenshots are never touched when the broker data updates.
import { uid, pad, wallClock } from './stats.js';
import { takesBalance, logBalance } from './balance.js';
import { guessInitial } from './importers.js';
import { platformName } from './connectors.js';
import { mergeTwins } from './twins.js';

const localIso = (iso) => wallClock(iso); // instant → wall-clock time in your time zone
const BROKER = ['accountId', 'symbol', 'contract', 'direction', 'qty', 'entry', 'exit', 'entryPrice', 'exitPrice', 'fees', 'pnl'];
// What you wrote yourself. `plan` (stop and target) is not in here: planCollector.js fills that in from the orders.
export const annotated = (t) => t.reviewed || (t.notes && String(t.notes).trim()) || t.tags?.length || t.screenshots?.length || t.blockers?.length || t.rating || t.strategyId;
const ms = (iso) => new Date(iso).getTime();

export function applyConnectBatch(state, records, cursor, balances) {
  const sync = state.settings.connect || {};
  const skip = new Set(state.settings.sync?.skip || []);
  const foldedInto = new Set(sync.folded || []); // copies of an account already merged into the real one (sameAccount.js)
  let trades = [...state.trades];
  const accounts = [...state.accounts];
  const byConn = new Map(trades.map((t, i) => [t.connId, i]).filter(([k]) => k));
  let added = 0, updated = 0, linked = 0, removed = 0, skipped = 0;
  const fresh = [];
  const drop = new Set();
  const newAccounts = [];
  // Trades the broker's own fills have since corrected away, so the standalone journal can let go of its copy too.
  const replaced = new Set(sync.replaced || []);

  // A correction in the same import supersedes its earlier record.
  for (const r of new Map(records.map(row => [row.id, row])).values()) {
    if (foldedInto.has(r.account)) { skipped++; continue; }
    if (r.removed) {
      const i = byConn.get(r.id);
      if (i !== undefined && trades[i].atasId) {
        // Removing a connector correction cannot erase an independent ATAS record.
        const {connId, ...kept} = trades[i];
        trades[i] = kept;
      } else if (i !== undefined && !annotated(trades[i])) { drop.add(i); removed++; replaced.add(r.id); }
      continue;
    }
    if (r.pnl === null || r.pnl === undefined || !r.entry) { skipped++; continue; }
    const accountId = r.account;
    let acct = accounts.find((a) => a.id === accountId);
    if (!acct) {
      if (skip.has(accountId)) { skipped++; continue; }
      acct = { id: accountId, name: accountId, phase: /demo|sim/i.test(accountId) ? 'Personal' : 'Challenge', market: 'Futures', plan: 'Classic', status: 'Active', initial: guessInitial(accountId), profitTarget: 3000, maxDrawdown: 2000, dailyLossLimit: 1000, broker: platformName(r.source), autoSync: true, syncDisabled: false, createdAt: localIso(r.entry).slice(0, 10) };
      accounts.push(acct);
      newAccounts.push(accountId);
    }
    if (acct.syncDisabled) { skipped++; continue; }
    const broker = { accountId, symbol: r.symbol, contract: r.contract, direction: r.direction, qty: r.qty, entry: localIso(r.entry), exit: localIso(r.exit || r.entry), entryPrice: r.entryPrice, exitPrice: r.exitPrice, fees: r.fees, pnl: r.pnl, ...(r.feeFrom ? { feeFrom: r.feeFrom } : {}) };
    const i = byConn.get(r.id);
    if (i !== undefined) {
      const old = trades[i];
      if (old.accountId !== accountId) { skipped++; continue; }
      if (old.atasId && (old.direction!==broker.direction || old.symbol!==broker.symbol ||
          Number(old.qty)!==Number(broker.qty) || Math.abs(ms(old.entry)-ms(broker.entry))>2000 ||
          Math.abs(ms(old.exit)-ms(broker.exit))>2000)) { skipped++; continue; }
      if (old.atasId && old.fees > 0 && !broker.fees) {
        broker.fees=old.fees;
        broker.pnl=Math.round((r.pnl-old.fees)*100)/100;
      }
      if (BROKER.some((k) => String(old[k] ?? '') !== String(broker[k] ?? ''))) { trades[i] = { ...old, ...broker }; updated++; }
      continue;
    }
    // the same trade may already be in the journal (ATAS sync, a file import) → link instead of duplicating
    const e = ms(broker.entry), x = ms(broker.exit);
    // Consecutive scalps can have the same size and direction seconds apart.
    // Match one unambiguous execution by price and time, never proximity alone.
    let j = -1;
    for (let idx=0;idx<trades.length;idx++) {
      const t=trades[idx];
      // `sharedFrom`: added from another of your computers, whose broker feed may have named it differently.
      if ((!t.connId || t.sharedFrom) && t.accountId === accountId
      && t.symbol === broker.symbol && t.direction === broker.direction && Number(t.qty) === Number(broker.qty)
      && (!t.contract || !broker.contract || t.contract === broker.contract)
      && Math.abs(Number(t.entryPrice) - Number(broker.entryPrice)) < 0.0001
      && Math.abs(Number(t.exitPrice) - Number(broker.exitPrice)) < 0.0001
      && Math.abs(ms(t.entry) - e) <= 2000 && Math.abs(ms(t.exit) - x) <= 2000) {
        if (j!==-1) { j=-1; break; }
        j=idx;
      }
    }
    if (j >= 0) { trades[j] = { ...trades[j], connId: r.id, sharedFrom: undefined }; byConn.set(r.id, j); linked++; continue; }
    fresh.push({ id: uid('t'), ...broker, connId: r.id, source: r.source, tags: [], notes: '', rating: 0, reviewed: false, screenshots: [], strategyId: null });
    byConn.set(r.id, -1);
    replaced.delete(r.id);
    added++;
  }
  if (drop.size) trades = trades.filter((_, i) => !drop.has(i));
  // live balances from add-on heartbeats (same place the ATAS balances go, so balance-based P&L and drawdown use them)
  let syncSettings = state.settings.sync;
  if (balances?.length) {
    const b = { ...(syncSettings?.balances || {}) };
    let log = syncSettings?.balanceLog || {};
    for (const x of balances) {
      if (!x.account || !takesBalance(state, x.account, x.balance)) continue; // $0 from a breached / closed account
      log = logBalance(log, x.account, Number(x.balance), localIso(x.at || new Date()));
      const eq = Number(x.balance) + (Number(x.openPnl) || 0);
      b[x.account] = { ...x, peakEquity: Math.max(Number(b[x.account]?.peakEquity) || 0, eq, Number(x.balance)) };
    }
    syncSettings = { ...syncSettings, balances: b, balanceLog: log };
    // a brand-new account: take its starting balance from the live balance minus the trades we know about,
    // so balance-based P&L starts out matching the trades (edit it on the Accounts page if you know the real one)
    for (const id of newAccounts) {
      const live = Number(b[id]?.balance);
      if (!Number.isFinite(live)) continue;
      const known = [...fresh, ...trades].filter((t) => t.accountId === id).reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
      const k = accounts.findIndex((a) => a.id === id);
      if (k >= 0) accounts[k] = { ...accounts[k], initial: Math.round((live - known) * 100) / 100 };
    }
  }
  const next = { ...state, accounts, trades: mergeTwins([...fresh.reverse(), ...trades]), settings: { ...state.settings, sync: syncSettings, connect: { ...sync, ...(replaced.size || sync.replaced ? { replaced: [...replaced].slice(-1000) } : {}), lastSync: new Date().toISOString(), ...(cursor != null ? { cursor } : {}) } } };
  if (added) {
    const net = fresh.reduce((s, t) => s + t.pnl, 0);
    const from = [...new Set(fresh.map((t) => platformName(t.source)))].join(', ');
    next.notifications = [{ id: uid('n'), title: `${added} new trade${added > 1 ? 's' : ''} from ${from}`, body: `Net ${net >= 0 ? '+' : '-'}$${Math.abs(net).toFixed(2)} · review them in your Inbox`, date: localIso(new Date().toISOString()), read: false, link: '#/journal/inbox' }, ...(state.notifications || [])];
  }
  return { next, added, updated, linked, removed, skipped, newAccounts };
}
