// What was known when. A figure is often dated weeks before anyone could read it, and many are changed later. The
// server notes when it first saw each figure and what it said before a change; from that (or, for older dates, from how
// long each series usually takes to come out) a page can be read as it stood on an earlier day.
import { lagOf } from './seriesMeta.js';

const DAY = 86400000;
const TRACK = 3 * 366 * DAY; // changes to figures older than this aren't kept
const MAX = 3000;

/** Compare a fresh copy of a series with the saved one → { since, seen: { date: ms }, rev: [[date, old value, ms]] } */
export function noteChanges(old, obs, now) {
  if (!old?.obs?.length) return { since: now, seen: {}, rev: [] };
  const v = { since: old.v?.since ?? old.at ?? now, seen: { ...(old.v?.seen || {}) }, rev: [...(old.v?.rev || [])] };
  const was = new Map(old.obs), last = old.obs[old.obs.length - 1][0], from = new Date(now - TRACK).toISOString().slice(0, 10);
  for (const [d, x] of obs) {
    if (d < from) continue;
    if (!was.has(d)) { if (d > last) v.seen[d] = now; } else if (was.get(d) !== x) v.rev.push([d, was.get(d), now]);
  }
  for (const d in v.seen) if (d < from) delete v.seen[d];
  if (v.rev.length > MAX) { v.rev = v.rev.slice(-MAX); v.since = v.rev[0][2] + 1; }
  return v;
}

/** A series as it stood at `asOf` (ms): later figures left out, later changes undone. */
export function knownAt(id, obs, v, asOf) {
  if (!obs?.length) return [];
  const lag = lagOf(id), slack = lag > 14 ? 3 : 1;
  const undo = new Map();
  for (const [d, x, at] of v?.rev || []) if (at > asOf && !undo.has(d)) undo.set(d, x); // the oldest change after that moment holds the value from before it
  const out = [];
  for (const [d, x] of obs) {
    const due = Date.parse(d) + (lag + slack) * DAY; // the usual release, plus a margin so nothing is shown early
    const seen = v?.seen?.[d];
    if ((seen ? Math.min(seen, due) : due) > asOf) continue;
    out.push([d, undo.has(d) ? undo.get(d) : x]);
  }
  return out;
}
/** Is a look back to `asOf` built on kept originals, or on today's figures with the usual release delay? */
export const keptSince = (v, asOf) => !!v?.since && asOf >= v.since;
