// Which releases and headlines a trade lived through, and which trades were on when a release came out. Compared as
// instants, so it holds across time zones and daylight-saving changes.
import { homeInstant } from './lookBack.js';
const MIN = 60000;
const ms = (x) => (x ? homeInstant(x) : null);
/** A trade's place around an instant: 'open' · 'in' (entered soon after) · 'before' (closed shortly before) · null */
export function placeOf(t, at, { before = 30, after = 60 } = {}) {
  const a = ms(t.entry), b = ms(t.exit) ?? (t.exit ? null : Infinity);
  if (a == null || b == null) return null;
  if (a <= at && b >= at) return 'open';
  if (a > at && a - at <= after * MIN) return 'in';
  if (b < at && at - b <= before * MIN) return 'before';
  return null;
}
export const PLACE = { open: 'open through it', in: 'entered after it', before: 'closed just before it' };
/** Trades near one release, those holding through it first. */
export function tradesAround(e, trades) {
  if (e.allDay) return [];
  const at = ms(e.t), rank = { open: 0, in: 1, before: 2 };
  return (trades || []).filter((t) => !t.deleted).map((t) => ({ t, place: placeOf(t, at) })).filter((x) => x.place)
    .sort((x, y) => rank[x.place] - rank[y.place] || String(x.t.entry).localeCompare(String(y.t.entry)));
}
const SPAN = 3 * 86400000; // a longer hold shows its first and last stretch
/** The stretches of time to look at for a trade: from half an hour before the entry until it closed. */
export function spansOf(t, now = Date.now()) {
  const a = ms(t.entry), b = ms(t.exit) ?? now;
  if (a == null || b < a) return [];
  const from = a - 30 * MIN;
  return b - from <= 2 * SPAN ? [[from, b]] : [[from, from + SPAN], [b - SPAN, b]];
}
/** Releases inside a trade's life, worth knowing: high impact, or medium in a currency it moves with. */
export function eventsFor(t, events, spans, ccys = ['USD']) {
  return (events || []).filter((e) => !e.allDay && !e.holiday && (e.impact === 'high' || (e.impact === 'medium' && e.ccy === 'USD')) && ccys.includes(e.ccy) && spans.some(([a, b]) => ms(e.t) >= a && ms(e.t) <= b))
    .map((e) => ({ e, when: ms(e.t) < ms(t.entry) ? 'before' : 'during' }));
}
/** Headlines that had reached this journal while the trade was on (never ones that turned up later). */
export function headlinesFor(items, spans, market) {
  const seen = (x) => x.seen || x.t;
  return (items || []).filter((x) => !x.repeatOf && !x.filler && x.importance >= 2 && x.src !== 'calendar' && (!market || x.impacts?.[market] || x.importance >= 3) && spans.some(([a, b]) => seen(x) >= a && seen(x) <= b))
    .sort((a, b) => seen(a) - seen(b));
}
