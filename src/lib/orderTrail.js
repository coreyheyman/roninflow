// Your working orders over time, from the order changes the ATAS add-on records (/api/atas/orders): where each stop,
// target and pending entry sat, and when it moved, filled or was cancelled. Used to draw them on the charts and replays
// and to give each trade its plan (first stop, first target, planned R, how often they moved).
//
// An event: { id, t (UTC ms), account, symbol (contract, e.g. MNQZ6), side: 'buy' | 'sell', type: 'Limit' | 'Stop' |
// 'StopLimit' | 'Market', state: 'Active' | 'Done' | 'Failed', status, price, trigger, qty, unfilled }.

const wall = (iso) => Date.parse(iso); // journal times are local wall-clock (as the charts read them)
const root = (s) => {
  const u = String(s || '').toUpperCase().split(/[\s.@:]/)[0];
  const m = /^([A-Z0-9]{1,5}?)([FGHJKMNQUVXZ])(\d{1,4})$/.exec(u);
  return m ? m[1] : u;
};
const isStop = (type) => /stop/i.test(String(type || ''));
const levelOf = (e) => (isStop(e.type) && Number(e.trigger) > 0 ? Number(e.trigger) : Number(e.price) || Number(e.trigger) || 0);

/**
 * Order changes → line segments: one per position an order sat at, from when it was placed (or moved there) to when it
 * moved again, filled or was cancelled. `end` is Infinity for an order still working.
 */
export function orderSegments(events) {
  const by = new Map();
  for (const e of events || []) if (e && e.id != null) (by.get(String(e.id)) || by.set(String(e.id), []).get(String(e.id))).push(e);
  const out = [];
  for (const [id, list] of by) {
    list.sort((a, b) => a.t - b.t);
    let cur = null;
    for (const e of list) {
      const active = e.state === 'Active' && !/fill|cancel|reject/i.test(String(e.status || ''));
      const price = levelOf(e);
      if (cur && (!active || price !== cur.price || Number(e.unfilled ?? e.qty) !== cur.qty)) {
        cur.end = e.t;
        cur.endedBy = !active ? (/fill/i.test(String(e.status || '')) || (e.state === 'Done' && Number(e.unfilled) === 0) ? 'filled' : 'cancelled') : 'moved';
        out.push(cur);
        cur = null;
      }
      if (active && !cur && price > 0 && String(e.type) !== 'Market') {
        cur = { id, start: e.t, end: Infinity, endedBy: 'open', price, side: e.side, type: e.type, qty: Number(e.unfilled ?? e.qty) || Number(e.qty) || 1, account: e.account, symbol: root(e.symbol), contract: e.symbol };
      }
    }
    if (cur) out.push(cur);
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * What each segment was for, judged against the trade open when it was placed (same account and market): the stop
 * loss, a target, an exit on the losing side, a scale-in — or a pending entry when no trade was open.
 */
export function classify(segments, trades) {
  const open = (s) => trades.find((t) => t.accountId === s.account && root(t.symbol) === s.symbol && wall(t.entry) - 2000 <= s.start && s.start <= wall(t.exit || t.entry) + 1000);
  return segments.map((s) => {
    const t = open(s);
    if (!t) return { ...s, role: 'entry', tradeId: null };
    const long = t.direction !== 'Short';
    const exitSide = long ? 'sell' : 'buy';
    if (s.side !== exitSide) return { ...s, role: 'add', tradeId: t.id };
    if (isStop(s.type)) return { ...s, role: 'sl', tradeId: t.id };
    const profit = long ? s.price >= Number(t.entryPrice) : s.price <= Number(t.entryPrice);
    return { ...s, role: profit ? 'tp' : 'exit', tradeId: t.id };
  });
}

/**
 * The live stop-loss and take-profit lines working at one instant `atMs` (UTC ms) of a replay.
 * Only currently active SL / TP orders are returned — moved, filled, cancelled and entry orders are omitted,
 * and any segment missing its end event is capped at its trade's exit so nothing lingers after close.
 */
export function activeBrackets(segments, atMs, trades = []) {
  if (!Number.isFinite(atMs) || !segments?.length) return [];
  const exitOf = new Map();
  for (const t of trades) if (t?.id && t.exit) exitOf.set(t.id, wall(t.exit));
  const out = [];
  const seen = new Map();
  for (const s of segments) {
    if (s.role !== 'sl' && s.role !== 'tp') continue;
    if (s.start > atMs) continue;
    const tradeExit = s.tradeId != null ? exitOf.get(s.tradeId) : null;
    const end = s.end !== Infinity ? s.end : (tradeExit ?? Infinity);
    if (atMs >= end) continue;
    if (tradeExit != null && atMs >= tradeExit + 1000) continue;
    const k = `${s.role}|${s.price}`;
    const prev = seen.get(k);
    if (prev) { prev.qty += s.qty || 1; continue; }
    const item = { id: s.id, role: s.role, price: s.price, qty: s.qty || 1, tradeId: s.tradeId };
    seen.set(k, item);
    out.push(item);
  }
  return out.sort((a, b) => (a.role === b.role ? a.price - b.price : a.role === 'sl' ? -1 : 1));
}

/**
 * A trade's plan from its orders: the first stop and target placed for it, where they ended up, how many times each
 * moved, and the R it was planned for (first target ÷ first stop, from the entry price).
 */
export function tradePlan(trade, segments) {
  const mine = segments.filter((s) => s.tradeId === trade.id);
  const sls = mine.filter((s) => s.role === 'sl'), tps = mine.filter((s) => s.role === 'tp');
  if (!sls.length && !tps.length) return null;
  const entry = Number(trade.entryPrice);
  const sl0 = sls[0]?.price ?? null, tp0 = tps[0]?.price ?? null;
  const risk = sl0 != null ? Math.abs(entry - sl0) : 0;
  return {
    sl0, tp0,
    slLast: sls.length ? sls[sls.length - 1].price : null,
    tpLast: tps.length ? tps[tps.length - 1].price : null,
    slMoves: Math.max(0, sls.length - new Set(sls.map((s) => s.id)).size),
    tpMoves: Math.max(0, tps.length - new Set(tps.map((s) => s.id)).size),
    plannedR: risk > 0 && tp0 != null ? Math.round((Math.abs(tp0 - entry) / risk) * 100) / 100 : null,
    riskPts: risk || null,
    stopped: sls.some((s) => s.endedBy === 'filled'),
    target: tps.some((s) => s.endedBy === 'filled'),
  };
}

/** The order changes for a window of time (UTC ms), from the journal's server. */
export async function fetchOrders({ from, to, account, symbol }) {
  const q = new URLSearchParams({ from: String(Math.floor(from)), to: String(Math.ceil(to)) });
  if (account) q.set('account', account);
  if (symbol) q.set('symbol', root(symbol));
  const r = await fetch(`/api/atas/orders?${q}`, { cache: 'no-store' });
  if (!r.ok) return [];
  const j = await r.json().catch(() => ({}));
  const ev = j.events || [];
  ev.since = j.since ?? null; // when the journal started recording orders (null: never, e.g. the home-server copy)
  return ev;
}

/** The window of time a set of trades covers, padded so stops placed before an entry show too. */
export function tradesWindow(trades) {
  let a = Infinity, b = -Infinity;
  for (const t of trades) { a = Math.min(a, wall(t.entry)); b = Math.max(b, wall(t.exit || t.entry)); }
  return Number.isFinite(a) ? { from: a - 30 * 60e3, to: b + 2 * 60e3 } : null;
}

/** Platforms that record working orders (ATAS's Journal Sync, RoninFlowX's). */
const PLAN_SOURCES = new Set(['atas', 'roninflowx']);
const SETTLE = 10 * 60e3; // wait for the add-on to send the orders after a trade closes

/** The trades still waiting for a plan, grouped by account, symbol and day. */
export function pendingPlanGroups(trades, now = Date.now(), since = null) {
  const groups = new Map();
  for (const t of trades) {
    if (!PLAN_SOURCES.has(t.source) || t.plan !== undefined || !t.entry) continue;
    const end = Date.parse(t.exit || t.entry);
    if (!(now - end > SETTLE) || now - end > 30 * 86400e3) continue;
    if (since != null && Date.parse(t.entry) < since) continue;
    const k = `${t.accountId}|${t.symbol}|${String(t.entry).slice(0, 10)}`;
    (groups.get(k) || groups.set(k, []).get(k)).push(t);
  }
  return [...groups.values()];
}
