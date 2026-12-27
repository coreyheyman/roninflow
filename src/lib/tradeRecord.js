// What a trade's record can prove: the plan as it was written, who changed each order, how it ended, and how sure the
// journal is about each screenshot. Nothing here fills a gap with a guess: what isn't recorded is named as missing.
import { symbolRoot, sameTrade } from './linkedTrades.js';
import { wallClock } from './stats.js';

const wall = (iso) => Date.parse(iso);
const isStop = (type) => /stop/i.test(String(type || ''));
const level = (e) => (isStop(e.type) && Number(e.trigger) > 0 ? Number(e.trigger) : Number(e.price) || Number(e.trigger) || 0);

/** What changed an order, in words (desktop/roninflow/orders.cjs names them). */
export const CAUSE_TEXT = {
  you: 'you, in RoninFlowX', copy: 'the copier', rules: 'RoninFlowX’s protection or risk rules', journal: 'the journal’s risk rules',
  pair: 'its other exit filled', outside: 'the broker or another app',
};

/**
 * One trade's orders and fills on a single clock: [{ t, kind, text, price, qty, by, role }], oldest first. `events`:
 * order changes for its account and market.
 */
export function orderTrail(trade, events) {
  const entry = wall(trade.entry), exit = wall(trade.exit || trade.entry), long = trade.direction !== 'Short';
  const by = new Map();
  for (const e of events || []) {
    if (e?.id == null || e.account !== trade.accountId || symbolRoot(e.symbol) !== symbolRoot(trade.symbol)) continue;
    (by.get(String(e.id)) || by.set(String(e.id), []).get(String(e.id))).push(e);
  }
  const out = [];
  for (const list of by.values()) {
    list.sort((a, b) => a.t - b.t);
    const first = list[0], last = list[list.length - 1], done = last.state !== 'Active';
    // orders working at some point between just before the entry and just after the exit
    if (first.t > exit + 5000 || (done && last.t < entry - 2000) || (!done && last.t < entry - 12 * 3600e3)) continue;
    const exitSide = first.side === (long ? 'sell' : 'buy');
    const price0 = level(first);
    const role = !exitSide ? 'entry' : isStop(first.type) ? 'stop' : (long ? price0 >= Number(trade.entryPrice) : price0 <= Number(trade.entryPrice)) ? 'target' : 'exit';
    let prev = null;
    for (const e of list) {
      const p = level(e), q = Number(e.unfilled) || Number(e.qty) || 0;
      if (e.state !== 'Active') out.push({ t: e.t, role, kind: /fill/i.test(e.status) || (e.state === 'Done' && Number(e.unfilled) === 0) ? 'filled' : e.state === 'Failed' || /reject/i.test(e.status) ? 'rejected' : 'cancelled', price: prev?.p ?? p, qty: Number(e.qty) || 0, by: e.by || '' });
      else if (!prev) out.push({ t: e.t, role, kind: 'placed', price: p, qty: q, by: e.by || '' });
      else if (prev.p !== p) out.push({ t: e.t, role, kind: 'moved', price: p, from: prev.p, qty: q, by: e.by || '' });
      else if (prev.q !== q) out.push({ t: e.t, role, kind: 'resized', price: p, qty: q, from: prev.q, by: e.by || '' });
      if (e.state === 'Active') prev = { p, q };
    }
  }
  out.push({ t: entry, role: 'trade', kind: 'in', price: Number(trade.entryPrice), qty: Number(trade.qty), by: '' });
  if (trade.exit) out.push({ t: exit, role: 'trade', kind: 'out', price: Number(trade.exitPrice), qty: Number(trade.qty), by: '' });
  const rank = { in: 0, placed: 1, moved: 2, resized: 2, filled: 3, out: 4, cancelled: 5, rejected: 1 };
  return out.sort((a, b) => a.t - b.t || rank[a.kind] - rank[b.kind]);
}

/** How a trade ended, from its trail: { text, sure }. */
export function exitCause(trail) {
  const out = trail.find((x) => x.kind === 'out');
  if (!out) return null;
  const near = (x) => Math.abs(x.t - out.t) <= 8000;
  const hit = trail.find((x) => x.kind === 'filled' && x.role !== 'entry' && x.role !== 'trade' && near(x));
  if (hit) {
    const moved = trail.filter((x) => x.kind === 'moved' && x.role === hit.role && x.t <= hit.t).pop();
    return { sure: true, text: `The ${hit.role === 'stop' ? 'stop' : hit.role === 'target' ? 'target' : 'exit order'} filled at ${hit.price}${moved ? `, after ${moved.by && CAUSE_TEXT[moved.by] ? CAUSE_TEXT[moved.by] : 'a change'} moved it from ${moved.from}` : ''}.` };
  }
  const gone = trail.filter((x) => x.kind === 'cancelled' && x.role !== 'entry' && near(x) && x.by && x.by !== 'pair').pop();
  if (gone) return { sure: gone.by !== 'outside', text: gone.by === 'you' ? 'You closed it in RoninFlowX before the stop or target was reached.' : gone.by === 'outside' ? 'It was closed from outside RoninFlowX: at the broker, in another app, or by the firm.' : `It was closed by ${CAUSE_TEXT[gone.by]}.` };
  return { sure: false, text: 'It closed at market. No stop or target filled at that time, and what sent the closing order wasn’t recorded.' };
}

// ---------- plan and decisions ----------
const LATE = 60e3;
/** Stamp a thesis or invalidation the first time it is written, and keep the first wording if it is changed later. */
export function stampPlan(trade, patch, now = Date.now()) {
  const out = { ...patch };
  const w = { ...(trade.planned || {}) };
  let changed = false;
  for (const k of ['thesis', 'invalidation']) {
    if (!(k in patch) || String(patch[k] || '') === String(trade[k] || '')) continue;
    const at = new Date(now).toISOString(), cur = w[k];
    if (!cur) w[k] = { first: at, last: at };
    // Typing is one edit. Coming back later is a revision, and the wording before it is kept.
    else w[k] = now - Date.parse(cur.last) > 10 * 60e3 && String(trade[k] || '').trim() ? { ...cur, last: at, orig: cur.orig ?? trade[k] } : { ...cur, last: at };
    changed = true;
  }
  if (changed) out.planned = w;
  return out;
}
/** 'before' | 'during' | 'after' the trade, or null: when that part of the plan was first written. */
export function plannedWhen(trade, k) {
  const at = Date.parse(trade.planned?.[k]?.first);
  if (!Number.isFinite(at)) return null;
  return at <= wall(trade.entry) + LATE ? 'before' : !trade.exit || at <= wall(trade.exit) ? 'during' : 'after';
}

/** Trades that were open during a day without closing on it, or closed on it after being opened earlier. */
export function heldOver(trades, date) {
  return trades.filter((t) => {
    if (!t.entry || !t.exit) return false;
    const a = String(t.entry).slice(0, 10), b = String(t.exit).slice(0, 10);
    return a !== b && a <= date && date <= b;
  }).sort((a, b) => String(a.entry).localeCompare(String(b.entry)));
}

// ---------- screenshots ----------
/** Is there more than one trade a picture could belong to? Copies of one trade on several accounts still count. */
export function shotDoubt(match, trade, caption = '') {
  if (match.kind !== 'trade') return null;
  const others = match.trades.filter((t) => t.id !== trade.id && (!caption || symbolRoot(t.symbol) === symbolRoot(trade.symbol)));
  if (!others.length) return null;
  const copies = others.every((t) => sameTrade(trade, t));
  return { others: others.slice(0, 6).map((t) => t.id), why: copies ? 'The same trade ran on more than one account.' : match.open ? 'More than one trade was open.' : 'More than one trade had just closed.' };
}
export const shotKey = (shot) => String(typeof shot === 'string' ? shot : shot?.orig || shot?.src || '').split('/').pop().slice(0, 80);
/** Move a screenshot to another trade: gone from the first, on the second once, with its facts and marked as checked. */
export function moveShot(trades, fromId, toId, key) {
  const from = trades.find((t) => t.id === fromId), shot = from?.screenshots?.find((s) => shotKey(s) === key);
  if (!shot || fromId === toId || !trades.some((t) => t.id === toId)) return trades;
  const info = { ...(from.shotInfo?.[key] || {}), doubt: null, moved: true };
  return trades.map((t) => {
    if (t.id === fromId) { const { [key]: _, ...rest } = t.shotInfo || {}; return { ...t, screenshots: t.screenshots.filter((s) => shotKey(s) !== key), shotInfo: rest }; }
    if (t.id === toId) return { ...t, screenshots: (t.screenshots || []).some((s) => shotKey(s) === key) ? t.screenshots : [...(t.screenshots || []), shot], shotInfo: { ...(t.shotInfo || {}), [key]: info } };
    return t;
  });
}

/** Whether a picture shows the chart before the trade or after it: what you picked, else from when it was taken. */
export function shotRole(t, shot) {
  const info = t.shotInfo?.[shotKey(shot)];
  if (info?.role) return info.role === 'none' ? null : info.role;
  if (!info?.at) return null;
  const at = String(wallClock(info.at) || '').slice(0, 19), day = String(t.entry).slice(0, 10);
  if (at.slice(0, 10) !== day) return null;
  return at < String(t.entry).slice(0, 19) ? 'before' : t.exit && at > String(t.exit).slice(0, 19) ? 'after' : null;
}
export const setShotRole = (t, shot, role) => { const key = shotKey(shot); return { shotInfo: { ...(t.shotInfo || {}), [key]: { ...(t.shotInfo?.[key] || {}), role } } }; };
/** The two pictures to put next to each other: the last one before the entry and the first one after the exit. */
export function shotPair(t) {
  const of = (role) => (t.screenshots || []).filter((s) => shotRole(t, s) === role), at = (s) => t.shotInfo?.[shotKey(s)]?.at || 0;
  const before = of('before').sort((a, b) => at(b) - at(a))[0], after = of('after').sort((a, b) => at(a) - at(b))[0];
  return before && after ? { before, after } : null;
}

const fileId = (url) => String(url || '').match(/^\/api\/data\/images\/(img_[a-z0-9_]{4,60})$/i)?.[1] || null;
/** Only a picture saved as its own file can move between a trade and a day. */
export const canMoveToDay = (shot) => !!fileId(typeof shot === 'string' ? shot : shot?.src) && (typeof shot === 'string' || !shot?.orig || !!fileId(shot.orig));
/** Put a trade's picture on a diary day. It leaves every trade that shows it, because deleting it from the day deletes the file. */
export function shotToDay(state, tradeId, shot, day) {
  const key = shotKey(shot), t = state.trades.find((x) => x.id === tradeId), info = t?.shotInfo?.[key];
  if (!t || !canMoveToDay(shot) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return state;
  const id = fileId(typeof shot === 'string' ? shot : shot.src), images = state.diary?.[day]?.images || [];
  const img = { id, name: info?.name || 'screenshot.png', caption: '', addedAt: new Date().toISOString(), ...(info?.at ? { takenAt: info.at } : {}), ...(shot.orig ? { orig: fileId(shot.orig), annot: shot.annot || null } : {}) };
  const trades = state.trades.map((x) => {
    if (!(x.screenshots || []).some((s) => shotKey(s) === key)) return x;
    const { [key]: _gone, ...shotInfo } = x.shotInfo || {};
    return { ...x, screenshots: x.screenshots.filter((s) => shotKey(s) !== key), shotInfo };
  });
  return { ...state, trades, diary: { ...state.diary, [day]: { ...(state.diary?.[day] || {}), images: images.some((x) => x.id === id) ? images : [...images, img] } } };
}
/** Put a diary day's picture on a trade, with its drawings. */
export function dayShotToTrade(state, day, imageId, tradeId) {
  const images = state.diary?.[day]?.images || [], img = images.find((x) => x.id === imageId);
  if (!img || !state.trades.some((t) => t.id === tradeId)) return state;
  const link = (id) => `/api/data/images/${id}`, shot = img.annot ? { src: link(img.id), orig: link(img.orig || img.id), annot: img.annot } : link(img.id), key = shotKey(shot);
  return { ...state, diary: { ...state.diary, [day]: { ...state.diary[day], images: images.filter((x) => x.id !== imageId) } },
    trades: state.trades.map((t) => (t.id !== tradeId || (t.screenshots || []).some((s) => shotKey(s) === key) ? t : { ...t, screenshots: [...(t.screenshots || []), shot], shotInfo: { ...(t.shotInfo || {}), [key]: { name: img.name, ...(img.takenAt ? { at: img.takenAt } : {}) } } })) };
}
