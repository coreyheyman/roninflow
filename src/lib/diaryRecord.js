// When each part of a day was written. What was written first is kept, so a plan changed after the session can't pass
// for the plan you traded.
const TRACK = ['notes', 'pre', 'post'];
const localDay = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const blank = (v) => v == null || (typeof v === 'string' ? !v.replace(/<[^>]+>/g, '').trim() : !Object.values(v).some((x) => x && (typeof x !== 'object' || Object.keys(x).length)));
/** The day's entry with `patch` laid over it. A change on a later day keeps the earlier wording as the original. */
export function writeDiary(cur = {}, patch, now = Date.now()) {
  const next = { ...cur, ...patch };
  const written = { ...(cur.written || {}) };
  let touched = false;
  for (const k of TRACK) {
    if (!(k in patch) || JSON.stringify(patch[k]) === JSON.stringify(cur[k])) continue;
    const at = new Date(now).toISOString(), w = written[k];
    if (blank(cur[k])) written[k] = { ...(w || {}), first: w?.first || at, last: at };
    else {
      const lastDay = w?.last ? localDay(Date.parse(w.last)) : null;
      const revised = lastDay !== localDay(now);
      const v = typeof cur[k] === 'string' ? cur[k].slice(0, 40000) : cur[k];
      written[k] = { first: w?.first || null, last: at, ...(w?.orig !== undefined ? { orig: w.orig, origAt: w.origAt } : revised ? { orig: v, origAt: w?.last || null } : {}) };
    }
    touched = true;
  }
  return touched ? { ...next, written } : next;
}
/** Was the pre-session check-in filled in before the first trade? null: no check-in time or no trades. */
export function checkedInFirst(entry, firstEntry) {
  const at = Date.parse(entry?.written?.pre?.first || entry?.pre?.at);
  const t = Date.parse(firstEntry);
  return Number.isFinite(at) && Number.isFinite(t) ? at <= t : null;
}
