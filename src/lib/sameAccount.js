// One account can end up in the journal twice: "ABC123" and "ABC123 (Rithmic)". RoninFlowX adds the connection to a
// name when two firms use the same one, and for a while it took ATAS showing a Rithmic account for a second firm.
// This folds such a copy back into the real account. It only acts when the trades themselves show it is the same
// account, so two firms that really share a name stay apart.
const COPY = /^(.+) \((?:Rithmic|Interactive Brokers|ATAS|ProjectX|Tradovate|CQG)\)$/;
const NEAR = 15000; // the two feeds stamp a close up to ten seconds apart
const ms = (t) => new Date(t).getTime();
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
const sameTrade = (a, b) => a.symbol === b.symbol && a.direction === b.direction && Number(a.qty) === Number(b.qty)
  && close(a.entryPrice, b.entryPrice) && close(a.exitPrice, b.exitPrice)
  && Math.abs(ms(a.entry) - ms(b.entry)) <= NEAR && Math.abs(ms(a.exit) - ms(b.exit)) <= NEAR;
const empty = (v) => v === undefined || v === null || v === '' || v === 0 || v === false || (Array.isArray(v) && !v.length);

/** The kept trade, with anything you wrote or attached on the copy added to it. */
function join(keep, copy) {
  const out = { ...keep };
  for (const [k, v] of Object.entries(copy)) {
    if (['id', 'accountId', 'connId', 'source'].includes(k) || empty(v)) continue;
    if (['tags', 'blockers', 'screenshots'].includes(k)) out[k] = [...new Set([...(keep[k] || []), ...v])];
    else if (k === 'notes' && !empty(keep.notes)) { if (!String(keep.notes).includes(String(v).trim())) out.notes = `${keep.notes}\n${v}`; }
    else if (empty(keep[k])) out[k] = v;
  }
  return out;
}

/** Every mention of the copy's name, as a value or a key, becomes the real one. What the real account already has wins. */
function rename(v, names) {
  if (typeof v === 'string') return names.get(v) ?? v;
  if (Array.isArray(v)) {
    const list = v.map((x) => rename(x, names));
    return v.some((x) => names.has(x)) ? [...new Set(list)] : list;
  }
  if (!v || typeof v !== 'object') return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!names.has(k)) out[k] = rename(x, names);
  for (const [k, x] of Object.entries(v)) if (names.has(k) && !(names.get(k) in out)) out[names.get(k)] = rename(x, names);
  return out;
}

/** Returns the same state when there is nothing to fold. */
export function foldCopies(state) {
  if (!state?.accounts?.some((a) => COPY.test(a.id))) return state;
  const known = new Set(state.settings?.connect?.folded || []);
  const ids = new Set(state.accounts.map((a) => a.id)), names = new Map(), gone = new Set(), joined = new Map(), moved = new Map();
  for (const { id } of state.accounts) {
    const real = COPY.exec(id)?.[1];
    if (!real || !ids.has(real)) continue;
    const mine = state.trades.filter((t) => t.accountId === real), copies = state.trades.filter((t) => t.accountId === id);
    const used = new Set(), pairs = new Map();
    for (const c of copies) {
      const best = mine.filter((t) => !used.has(t.id) && sameTrade(t, c)).sort((a, b) => Math.abs(ms(a.entry) - ms(c.entry)) - Math.abs(ms(b.entry) - ms(c.entry)))[0];
      if (best) { used.add(best.id); pairs.set(c.id, best); }
    }
    // Trades after the real account's last one can't have a twin yet, so they say nothing either way.
    const last = Math.max(...mine.map((t) => ms(t.entry))) + NEAR, comparable = copies.filter((c) => ms(c.entry) <= last).length;
    // Once folded, always folded: a leftover from another computer has too few trades to show it again.
    if (!known.has(id) && (pairs.size < 3 || pairs.size < comparable * 0.8)) continue;
    names.set(id, real);
    const taken = new Set(mine.map((t) => t.connId).filter(Boolean));
    for (const c of copies) {
      const twin = pairs.get(c.id);
      if (twin) { joined.set(twin.id, join(twin, c)); gone.add(c.id); continue; }
      const connId = c.connId?.replace(`|${id}|`, `|${real}|`);
      moved.set(c.id, { ...c, accountId: real, connId: taken.has(connId) ? undefined : connId });
    }
  }
  if (!names.size) return state;
  const { trades, accounts, settings = {}, ...rest } = state;
  const sync = { ...(settings.sync || {}) }, balances = { ...(sync.balances || {}) }, log = { ...(sync.balanceLog || {}) };
  for (const [copy, real] of names) {
    const a = balances[real], b = balances[copy];
    if (b) balances[real] = { ...(a && ms(a.at) > ms(b.at) ? a : b), account: real, peakEquity: Math.max(Number(a?.peakEquity) || 0, Number(b.peakEquity) || 0) };
    if (Array.isArray(log[copy])) {
      const days = new Map((Array.isArray(log[real]) ? log[real] : []).map((x) => [x.d, x]));
      for (const x of log[copy]) if (!days.has(x.d) || ms(x.at) > ms(days.get(x.d).at)) days.set(x.d, x);
      log[real] = [...days.values()].sort((x, y) => (x.d < y.d ? -1 : 1));
    }
    delete balances[copy]; delete log[copy];
  }
  const next = rename({ ...rest, settings }, names);
  if (settings.sync) next.settings.sync = { ...next.settings.sync, ...(sync.balances ? { balances } : {}), ...(sync.balanceLog ? { balanceLog: log } : {}) };
  // Remembered, so the copy's old records waiting in the connector inbox are not imported again.
  next.settings.connect = { ...(next.settings.connect || {}), folded: [...new Set([...(settings.connect?.folded || []), ...names.keys()])] };
  return { ...next, accounts: accounts.filter((a) => !names.has(a.id)), trades: trades.filter((t) => !gone.has(t.id)).map((t) => joined.get(t.id) || moved.get(t.id) || t) };
}
