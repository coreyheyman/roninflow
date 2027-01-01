// Coaching findings a trader can check: each one names the trades behind it, what they are compared with,
// how sure it can be, and one thing to do next whose result is measured afterwards. Everything is worked out
// here from the journal. No AI provider sees it.
import { symbolRoot } from './linkedTrades.js';
import { isLoss, winPct } from './stats.js';

const COPY_SECONDS = 5; // copies land on follower accounts within moments of each other
const QUICK_SECONDS = 120;
const day = (iso) => iso.slice(0, 10);
const time = (iso) => new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).getTime();
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/**
 * One entry copied to six accounts is one decision, not six. Copies are joined and the result is counted per account,
 * so adding accounts can't make a habit look better or worse.
 */
export function decisions(trades) {
  const out = [];
  for (const t of trades.filter((x) => x.entry && Number.isFinite(x.pnl)).sort((a, b) => a.entry.localeCompare(b.entry))) {
    const at = time(t.entry), root = symbolRoot(t.symbol).replace(/^M(?=(ES|NQ|GC|CL|YM)$)/, '').replace(/^M2K$/, 'RTY');
    let d = null;
    for (let i = out.length - 1; i >= 0 && at - out[i].at <= COPY_SECONDS * 1000; i--) {
      if (out[i].root === root && out[i].direction === t.direction && !out[i].trades.some((x) => x.accountId === t.accountId)) { d = out[i]; break; }
    }
    if (d) d.trades.push(t); else out.push({ at, root, direction: t.direction, entry: t.entry, trades: [t] });
  }
  for (const d of out) {
    d.pnl = mean(d.trades.map((t) => t.pnl));
    d.exit = d.trades.reduce((m, t) => ((t.exit || t.entry) > m ? t.exit || t.entry : m), '');
    d.qty = Math.max(...d.trades.map((t) => t.qty || 0));
  }
  // what the trader knew at each entry: only trades already closed that day
  const perDay = new Map();
  out.forEach((d, i) => {
    let losses = 0, last = null;
    const before = [];
    for (let j = i - 1; j >= 0 && day(out[j].entry) === day(d.entry); j--) if (time(out[j].exit) <= d.at) before.push(out[j]);
    before.sort((a, b) => b.exit.localeCompare(a.exit));
    last = before[0] || null;
    for (const b of before) { if (isLoss(b)) losses++; else break; }
    d.sinceLoss = last && isLoss(last) ? (d.at - time(last.exit)) / 1000 : Infinity;
    d.streak = losses;
    d.nth = (perDay.get(day(d.entry)) || 0) + 1;
    perDay.set(day(d.entry), d.nth);
    const sizes = out.slice(Math.max(0, i - 20), i).filter((x) => x.root === d.root).map((x) => x.qty).sort((a, b) => a - b);
    d.big = sizes.length >= 8 && d.qty >= 1.5 * sizes[sizes.length >> 1];
  });
  return out;
}

const hourText = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
/** A habit by its key, so a drill chosen weeks ago still means the same thing. */
export function habit(key) {
  const [k, v] = key.split(':');
  switch (k) {
    case 'quick': return { test: (d) => d.sinceLoss < QUICK_SECONDS, title: 'Entering within two minutes of a loss', other: 'all other entries', drill: 'After a losing trade, wait two full minutes before the next entry.' };
    case 'streak': return { test: (d) => d.streak >= 2, title: 'Trading on after two losses in a row', other: 'entries before that point', drill: 'Stop for the day after two losses in a row.' };
    case 'many': return { test: (d) => d.nth > 5, title: 'The sixth trade of the day and later', other: 'the first five', drill: 'Take at most five trades a day.' };
    case 'size': return { test: (d) => d.big, title: 'Trading at least half again your usual size', other: 'your usual size', drill: 'Keep to your usual size on every trade.' };
    case 'hour': return { test: (d) => new Date(d.at).getHours() === Number(v), title: `Entries between ${hourText(+v)} and ${hourText((+v + 1) % 24)}`, other: 'other hours', drill: `No new entries between ${hourText(+v)} and ${hourText((+v + 1) % 24)}.` };
    case 'market': return { test: (d) => d.root === v, title: `Trading ${v}`, other: 'other markets', drill: `Leave ${v} alone, or trade it at the smallest size.` };
    default: return null;
  }
}

/** Two groups' averages compared; t is Welch's, so uneven sizes and swings are allowed for. */
function compare(inside, outside) {
  const a = inside.map((d) => d.pnl), b = outside.map((d) => d.pnl);
  const ma = mean(a), mb = mean(b);
  const vr = (x, m) => x.reduce((s, v) => s + (v - m) ** 2, 0) / Math.max(1, x.length - 1);
  const se = Math.sqrt(vr(a, ma) / a.length + vr(b, mb) / b.length);
  return { n: a.length, avg: ma, otherN: b.length, otherAvg: mb, total: ma * a.length, winRate: winPct(a.filter((v) => v > 0).length, a.filter((v) => v < 0).length) / 100,
    otherWinRate: winPct(b.filter((v) => v > 0).length, b.filter((v) => v < 0).length) / 100, t: se ? (ma - mb) / se : 0 };
}

const MIN = 10;
/**
 * Habits that cost money, most expensive first, and ones that paid. A habit is listed only when its trades lost money
 * and did worse than the rest. "clear" needs 30 trades and a gap chance would rarely produce, allowing for how many were tried.
 */
export function findings(trades) {
  const list = decisions(trades);
  const keys = ['quick', 'streak', 'many', 'size',
    ...[...new Set(list.map((d) => new Date(d.at).getHours()))].map((h) => `hour:${h}`), ...[...new Set(list.map((d) => d.root))].map((r) => `market:${r}`)];
  const rows = [];
  for (const key of keys) {
    const h = habit(key), inside = list.filter(h.test), outside = list.filter((d) => !h.test(d));
    if (inside.length < MIN || outside.length < MIN) continue;
    const c = compare(inside, outside);
    if (c.avg < 0 ? c.t > -1 : c.t < 2) continue;
    rows.push({ key, ...h, ...c, sure: c.n >= 30 && Math.abs(c.t) >= 2.6 ? 'clear' : 'early', trades: inside.flatMap((d) => d.trades.map((t) => t.id)) });
  }
  return { decisions: list.length, tried: keys.length, from: list[0]?.entry.slice(0, 10) ?? null, to: list[list.length - 1]?.entry.slice(0, 10) ?? null,
    costs: rows.filter((r) => r.avg < 0).sort((a, b) => a.total - b.total).slice(0, 4),
    pays: rows.filter((r) => r.avg > 0 && /^(hour|market)/.test(r.key)).sort((a, b) => b.total - a.total).slice(0, 2) };
}

/** How often a habit happened before a drill began and since, out of the decisions made. */
export function drillProgress(trades, key, since) {
  const h = habit(key);
  if (!h) return null;
  const list = decisions(trades), part = (l) => { const hit = l.filter(h.test); return { n: l.length, hits: hit.length, pnl: hit.reduce((s, d) => s + d.pnl, 0), trades: hit.flatMap((d) => d.trades.map((t) => t.id)) }; };
  return { ...h, before: part(list.filter((d) => d.entry < since)), after: part(list.filter((d) => d.entry >= since)) };
}

const DAYS = 10;
/**
 * Days when the routine was done against days when it was started and not finished, by the day's result.
 * `rows`: [{ net, ticks, late }] a day, `ticks` being { step id: true }. Days filled in after the first trade are left out,
 * because the result may have colored them, and so are days with nothing ticked: that is not the same as skipping it.
 */
export function routineResults(rows, steps) {
  const known = rows.filter((r) => steps.some((s) => r.ticks?.[s.id])), use = known.filter((r) => !r.late);
  const group = (l) => ({ n: l.length, avg: l.length ? mean(l.map((r) => r.net)) : null, green: l.length ? l.filter((r) => r.net > 0).length / l.length : null });
  const split = (test) => {
    const a = use.filter(test), b = use.filter((r) => !test(r)), enough = a.length >= DAYS && b.length >= DAYS;
    const vr = (l) => { const m = mean(l.map((r) => r.net)); return l.reduce((s, r) => s + (r.net - m) ** 2, 0) / Math.max(1, l.length - 1); };
    const se = enough ? Math.sqrt(vr(a) / a.length + vr(b) / b.length) : 0, gap = enough ? mean(a.map((r) => r.net)) - mean(b.map((r) => r.net)) : null;
    // Normal luck covers a gap of about two standard errors.
    return { done: group(a), not: group(b), enough, gap, beyondLuck: enough && Math.abs(gap) > 2.6 * se };
  };
  return { days: use.length, late: known.length - use.length, blank: rows.length - known.length,
    all: split((r) => steps.every((s) => r.ticks[s.id])), steps: steps.map((s) => ({ ...s, ...split((r) => !!r.ticks[s.id]) })) };
}
