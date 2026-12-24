// What RoninFlowX's market replay needs from the journal, and what it hands back (same computer only):
//   GET  /api/suite/replay/setup?symbol=NQ             strategies, replay sessions and the days traded in that market
//   GET  /api/suite/replay/day?symbol=NQ&date=…        that day's trades with every fill, and each stop, target and entry
//                                                      order as it was placed, moved, filled or cancelled
//   POST /api/suite/replay/results { trades: [...] }   finished replay trades → a backtest session per name and market
// Replay trades only ever go into Backtesting. They never touch the journal's own trades.
import { rootOf, pointValueOf, localIso } from './src/lib/backtest.js';
import { orderSegments, classify } from './src/lib/orderTrail.js';

const TWIN = { MES: 'ES', MNQ: 'NQ', MGC: 'GC', MCL: 'CL', M2K: 'RTY', MYM: 'YM' };
const market = (s) => { const r = rootOf(s); return TWIN[r] || r; };
const ms = (iso) => Date.parse(iso);
const r2 = (v) => Math.round(v * 100) / 100;

export function replaySetup(state, symbol) {
  const want = market(symbol);
  const days = new Map();
  for (const t of state.trades || []) {
    if (!t?.entry || market(t.symbol) !== want) continue;
    const date = String(t.entry).slice(0, 10);
    const d = days.get(date) || { date, trades: 0, net: 0, accounts: {} };
    d.trades += 1; d.net = r2(d.net + (Number(t.pnl) || 0));
    d.accounts[t.accountId] = (d.accounts[t.accountId] || 0) + 1;
    days.set(date, d);
  }
  return {
    strategies: (state.strategies || []).map((s) => ({ id: s.id, name: s.name })),
    sessions: (state.backtests || []).map((b) => ({ id: b.id, name: b.name, symbol: b.symbol, strategyId: b.strategyId || null, trades: (b.trades || []).length })),
    accounts: Object.fromEntries((state.accounts || []).map((a) => [a.id, a.name || a.id])),
    days: [...days.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 750),
  };
}

export function replayDay(state, events, symbol, date) {
  const want = market(symbol);
  const trades = (state.trades || []).filter((t) => t?.entry && String(t.entry).slice(0, 10) === date && market(t.symbol) === want);
  const orders = classify(orderSegments(events.filter((e) => market(e.symbol) === want)), trades);
  return {
    trades: trades.map((t) => ({
      id: t.id, account: t.accountId, symbol: t.symbol, long: t.direction !== 'Short', qty: Number(t.qty) || 0, pnl: Number(t.pnl) || 0,
      entry: ms(t.entry), exit: ms(t.exit || t.entry), entryPrice: Number(t.entryPrice), exitPrice: Number(t.exitPrice), notes: t.notes || '',
      stop: Number(t.stop) || null, target: Number(t.target) || null,
      // Without separate fills the trade went in once and out once.
      fills: (Array.isArray(t.fills) && t.fills.length ? t.fills : [t]).map((f) => ({ entry: ms(f.entry), entryPrice: Number(f.entryPrice), exit: ms(f.exit), exitPrice: Number(f.exitPrice), qty: Number(f.qty) || 0 }))
        .filter((f) => Number.isFinite(f.entry) && Number.isFinite(f.entryPrice) && f.qty > 0),
    })).sort((a, b) => a.entry - b.entry),
    orders: orders.filter((o) => trades.some((t) => t.accountId === o.account)).map((o) => ({ id: o.id, account: o.account, role: o.role, side: o.side, type: o.type, price: o.price, qty: o.qty,
      start: o.start, end: Number.isFinite(o.end) ? o.end : null, endedBy: o.endedBy, trade: o.tradeId })),
  };
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'practice';

/** Adds finished replay trades to their backtest session. Returns the new state, or null when nothing was new. */
export function addReplayTrades(state, rows, now = new Date()) {
  const list = [...(state.backtests || [])];
  let changed = false;
  for (const r of rows) {
    if (r.hindsight || !r.run || !(r.qty > 0) || ![r.entry, r.exit, r.entry_ms, r.exit_ms, r.net].every(Number.isFinite)) continue;
    const symbol = rootOf(r.run.market);
    const name = String(r.run.name || 'Practice').slice(0, 80);
    const strategyId = (state.strategies || []).some((s) => s.id === r.run.strategy_id) ? r.run.strategy_id : null;
    let i = list.findIndex((b) => b.source === 'replay' && b.symbol === symbol && b.name === name);
    // A session made on the Backtesting page under the same name takes them too.
    if (i < 0) i = list.findIndex((b) => b.symbol === symbol && b.name === name);
    if (i < 0) {
      list.push({ id: `bt_replay_${slug(symbol)}_${slug(name)}`, source: 'replay', kind: r.run.kind, name, symbol, date: localIso(r.entry_ms / 1000).slice(0, 10), startTime: localIso(r.run.start_ms / 1000).slice(11, 16),
        pv: pointValueOf(symbol), fee: 0, strategyId, balance: Number(r.run.balance) || 50000, trades: [], days: [], createdAt: now.toISOString() });
      i = list.length - 1;
    }
    const s = list[i];
    const id = `rfx_${r.id}`;
    if ((s.trades || []).some((t) => t.id === id)) continue;
    const pv = pointValueOf(r.symbol), long = r.side === 'Buy';
    const gross = (r.exit - r.entry) * (long ? 1 : -1) * r.qty * pv;
    const entry = localIso(r.entry_ms / 1000), exit = localIso(r.exit_ms / 1000);
    const trade = { id, accountId: 'backtest', symbol: r.symbol, direction: long ? 'Long' : 'Short', entry, exit, qty: r.qty, entryPrice: r.entry, exitPrice: r.exit,
      fees: /^(CRYPTO|STOCK):/.test(r.symbol) ? 0 : Math.max(0, r2(gross - r.net)), pnl: r2(r.net), tags: [], strategyId: s.strategyId || strategyId, notes: r.note || '', rating: 0, reviewed: false, screenshots: [] };
    const day = entry.slice(0, 10);
    list[i] = { ...s, trades: [...(s.trades || []), trade], days: [...new Set([...(s.days || []), day])], date: day, updatedAt: now.toISOString() };
    changed = true;
  }
  return changed ? { ...state, backtests: list } : null;
}

export function createReplayHandler({ data, orders, log = () => {} }) {
  const send = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
  const read = (req) => new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { s += c; if (s.length > 5e6) { reject(new Error('Too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  return async function replayHandler(req, res) {
    try {
      const url = new URL(req.url, 'http://x');
      const route = url.pathname.replace(/^\/api\/suite\/replay/, '');
      const symbol = url.searchParams.get('symbol') || '';
      const { json, version } = data.current();
      if (!json) return send(res, 409, { ok: false, error: 'Open the journal once first' });
      if (req.method === 'POST' && route === '/results') {
        const rows = (await read(req)).trades;
        if (!Array.isArray(rows)) return send(res, 400, { ok: false, error: 'trades required' });
        const cur = data.current();
        const next = addReplayTrades(JSON.parse(cur.json), rows);
        if (next && !data.commit(next, cur.version)) return send(res, 409, { ok: false, error: 'The journal changed. Try again.' });
        return send(res, 200, { ok: true, ids: rows.map((r) => r.id) });
      }
      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'method' });
      if (route === '/setup') return send(res, 200, { ok: true, version, ...replaySetup(JSON.parse(json), symbol) });
      const date = url.searchParams.get('date') || '';
      if (route === '/day' && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
        const from = ms(`${date}T00:00:00`);
        const { events, since } = orders(from - 12 * 3600e3, from + 30 * 3600e3);
        return send(res, 200, { ok: true, ...replayDay(JSON.parse(json), events, symbol, date), ordersSince: since });
      }
      return send(res, 404, { ok: false, error: 'not found' });
    } catch (e) { log('[replay] ' + e.message); return send(res, 400, { ok: false, error: e.message }); }
  };
}
