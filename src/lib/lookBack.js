import { homeTimeZone, wallClock } from './stats.js';
/** A wall-clock time in your home time zone ("YYYY-MM-DDTHH:mm[:ss]", how trades are kept) → the instant, in ms. */
export function homeInstant(local) {
  const s = String(local || '');
  if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) { const t = Date.parse(s); return Number.isFinite(t) ? t : null; }
  const want = Date.parse(`${s.length === 16 ? `${s}:00` : s.slice(0, 19)}Z`);
  if (!Number.isFinite(want)) return null;
  let t = want;
  for (let i = 0; i < 3; i++) { const shown = Date.parse(`${wallClock(new Date(t))}Z`); if (shown === want) break; t += want - shown; }
  return t;
}
export { homeTimeZone };
