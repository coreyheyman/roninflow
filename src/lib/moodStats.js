// Daily diary mental-state analytics: mood (pre/post), sleep, focus, and execution vs. trading performance.
import { groupByDay, inRange, toDate, winPct } from './stats.js';
import { checkedInFirst } from './diaryRecord.js';
import { isWin, isLoss } from './stats.js';

/** Fewer days than this on either side, and a difference between them says little. */
export const ENOUGH_DAYS = 15;

export const MOOD_EMOJIS = ['😫', '😕', '😐', '🙂', '😄'];
export const MOOD_NAMES = ['Stressed', 'Low', 'Neutral', 'Good', 'Locked in'];
export const MOOD_BUCKETS = MOOD_EMOJIS.map((e, i) => `${e} ${i + 1}`);
export const STAR_BUCKETS = ['1★', '2★', '3★', '4★', '5★'];

export const clampRating = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 1 && n <= 5 ? Math.round(n) : null;
};

export const MOOD_FACTORS = {
  mood: {
    key: 'mood',
    label: 'Mood',
    fullLabel: 'Pre-session mood',
    kind: 'mood',
    of: (e) => clampRating(e?.pre?.mood ?? e?.mood),
  },
  sleep: {
    key: 'sleep',
    label: 'Sleep',
    fullLabel: 'Sleep',
    kind: 'star',
    of: (e) => clampRating(e?.pre?.sleep),
  },
  focus: {
    key: 'focus',
    label: 'Focus',
    fullLabel: 'Focus',
    kind: 'star',
    of: (e) => clampRating(e?.pre?.focus),
  },
  moodAfter: {
    key: 'moodAfter',
    label: 'After',
    fullLabel: 'Mood after',
    kind: 'mood',
    of: (e) => clampRating(e?.moodAfter ?? e?.post?.mood),
  },
  execution: {
    key: 'execution',
    label: 'Exec',
    fullLabel: 'Execution',
    kind: 'star',
    of: (e) => clampRating(e?.execution ?? e?.post?.execution),
  },
};

export const FACTOR_LIST = Object.values(MOOD_FACTORS);

export function ratingLabel(kind, rating) {
  if (!rating || rating < 1 || rating > 5) return 'Not logged';
  return kind === 'mood' ? `${MOOD_EMOJIS[rating - 1]} ${MOOD_NAMES[rating - 1]}` : `${rating}★`;
}

export function ratingShort(kind, rating) {
  if (!rating || rating < 1 || rating > 5) return 'Not logged';
  return kind === 'mood' ? MOOD_BUCKETS[rating - 1] : STAR_BUCKETS[rating - 1];
}

export function readDiaryState(entry) {
  if (!entry || typeof entry !== 'object') return { mood: null, moodAfter: null, sleep: null, focus: null, execution: null };
  return {
    mood: MOOD_FACTORS.mood.of(entry),
    moodAfter: MOOD_FACTORS.moodAfter.of(entry),
    sleep: MOOD_FACTORS.sleep.of(entry),
    focus: MOOD_FACTORS.focus.of(entry),
    execution: MOOD_FACTORS.execution.of(entry),
  };
}

/** Group trades & trading days by a 1–5 diary factor (mood, sleep, focus, moodAfter, execution). */
export function moodBreakdown(trades, diary = {}, factorKey = 'mood') {
  const factor = MOOD_FACTORS[factorKey] || MOOD_FACTORS.mood;
  const buckets = new Map();
  for (let r = 5; r >= 1; r--) {
    buckets.set(r, { rating: r, label: ratingLabel(factor.kind, r), short: ratingShort(factor.kind, r), days: 0, trades: 0, wins: 0, losses: 0, net: 0, grossWin: 0, grossLoss: 0, blockers: 0, flaggedTrades: 0, starts: [], nets: [] });
  }

  const byDay = groupByDay(trades);
  let loggedDays = 0;
  let loggedTrades = 0;
  let unloggedDays = 0;
  let lateDays = 0; // rated after the first trade, when the result may already have colored it
  const before = factor.key === 'mood' || factor.key === 'sleep' || factor.key === 'focus';

  for (const d of byDay) {
    const rating = factor.of(diary?.[d.date]);
    if (!rating) { unloggedDays += 1; continue; }
    const b = buckets.get(rating);
    b.days += 1;
    loggedDays += 1;
    if (before && checkedInFirst(diary[d.date], d.start) === false) lateDays += 1;
    const at = toDate(d.start); b.starts.push(at.getHours() * 60 + at.getMinutes()); b.nets.push(d.net);
    for (const t of d.trades) {
      b.trades += 1;
      loggedTrades += 1;
      b.net += t.pnl;
      if (isWin(t)) { b.wins += 1; b.grossWin += t.pnl; }
      else if (isLoss(t)) { b.losses += 1; b.grossLoss += -t.pnl; }
      const blks = Array.isArray(t.blockers) ? t.blockers.length : 0;
      if (blks > 0) { b.flaggedTrades += 1; b.blockers += blks; }
    }
  }

  const rows = [...buckets.values()].map((b) => ({
    ...b,
    winRate: winPct(b.wins, b.losses),
    avgTrade: b.trades ? b.net / b.trades : 0,
    avgDay: b.days ? b.net / b.days : 0,
    profitFactor: b.grossLoss ? b.grossWin / b.grossLoss : b.grossWin > 0 ? Infinity : 0,
    blockerRate: b.trades ? (b.flaggedTrades / b.trades) * 100 : 0,
  }));

  // High (4–5) vs Low (1–2) comparison when both have at least one trading session
  const sumGroup = (list) => {
    const days = list.reduce((a, r) => a + r.days, 0);
    const n = list.reduce((a, r) => a + r.trades, 0);
    const net = list.reduce((a, r) => a + r.net, 0);
    const wins = list.reduce((a, r) => a + r.wins, 0), losses = list.reduce((a, r) => a + (r.losses || 0), 0);
    const starts = list.flatMap((r) => r.starts).sort((a, b) => a - b), nets = list.flatMap((r) => r.nets);
    const mean = days ? nets.reduce((a, b) => a + b, 0) / days : 0, spread = days > 1 ? nets.reduce((a, v) => a + (v - mean) ** 2, 0) / (days - 1) / days : 0;
    return { days, trades: n, net, avgDay: days ? net / days : 0, winRate: winPct(wins, losses), start: starts.length ? starts[Math.floor(starts.length / 2)] : null, spread };
  };
  const high = sumGroup(rows.filter((r) => r.rating >= 4));
  const low = sumGroup(rows.filter((r) => r.rating <= 2));

  return {
    factor,
    rows,
    loggedDays,
    loggedTrades,
    unloggedDays,
    lateDays,
    compare: high.days > 0 && low.days > 0 ? { high, low, ...readCompare(high, low) } : null,
  };
}

/** Chronological daily timeline combining diary ratings (pre/post mood, sleep, focus, execution) and daily P&L. */
export function moodTimeline(trades, diary = {}, range = null) {
  const tradeDays = new Map(groupByDay(trades).map((d) => [d.date, d]));
  const dates = new Set(tradeDays.keys());

  for (const [date, entry] of Object.entries(diary || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const st = readDiaryState(entry);
    if (!st.mood && !st.moodAfter && !st.sleep && !st.focus && !st.execution) continue;
    if (range?.from && date < range.from) continue;
    if (range?.to && date > range.to) continue;
    // When trades exist and no explicit range is set, still include diary days inside or after the trade window
    dates.add(date);
  }

  const ordered = [...dates].sort();
  const points = ordered.map((date) => {
    const td = tradeDays.get(date);
    const st = readDiaryState(diary?.[date]);
    const shift = st.mood && st.moodAfter ? st.moodAfter - st.mood : null;
    const blockers = td ? td.trades.reduce((a, t) => a + (Array.isArray(t.blockers) ? t.blockers.length : 0), 0) : 0;
    return {
      date,
      ...st,
      shift,
      net: td ? td.net : null,
      trades: td ? td.count : 0,
      winRate: td ? td.winRate : null,
      blockers,
    };
  });

  // Only keep points if at least one diary rating exists across the timeline
  const hasAnyMood = points.some((p) => p.mood || p.moodAfter);
  const hasAnyPrep = points.some((p) => p.sleep || p.focus || p.execution);
  const avg = (arr) => (arr.length ? arr.reduce((a, x) => a + x, 0) / arr.length : null);

  const moods = points.map((p) => p.mood).filter(Boolean);
  const afters = points.map((p) => p.moodAfter).filter(Boolean);
  const shifts = points.map((p) => p.shift).filter((v) => v != null);
  const sleeps = points.map((p) => p.sleep).filter(Boolean);
  const focuses = points.map((p) => p.focus).filter(Boolean);
  const execs = points.map((p) => p.execution).filter(Boolean);
  const dropDays = points.filter((p) => p.shift != null && p.shift < 0).length;

  // Keep timeline focused: if there are unlogged trade days before the first logged diary day or sparse gaps,
  // trim leading/trailing days with zero diary entries when there are > 30 total days so the chart stays readable.
  let visible = points;
  if (hasAnyMood || hasAnyPrep) {
    const firstLogged = points.findIndex((p) => p.mood || p.moodAfter || p.sleep || p.focus || p.execution);
    const lastLogged = points.length - 1 - [...points].reverse().findIndex((p) => p.mood || p.moodAfter || p.sleep || p.focus || p.execution);
    if (firstLogged >= 0 && points.length > 20) {
      visible = points.slice(Math.max(0, firstLogged - 1), Math.min(points.length, lastLogged + 2));
    }
  }

  // Filter out points that have neither trades nor range match (safety check)
  if (range && (range.from || range.to)) {
    visible = visible.filter((p) => inRange({ entry: `${p.date}T12:00:00` }, range));
  }

  return {
    points: visible,
    hasAnyMood,
    hasAnyPrep,
    summary: {
      loggedMoodDays: moods.length,
      avgMood: avg(moods),
      avgMoodAfter: avg(afters),
      avgShift: avg(shifts),
      avgSleep: avg(sleeps),
      avgFocus: avg(focuses),
      avgExecution: avg(execs),
      dropDays,
    },
  };
}

/** How much a difference between good and bad days can carry: 'few' (too few days), 'even' (within normal swings) or 'gap'. */
function readCompare(high, low) {
  const few = Math.min(high.days, low.days) < ENOUGH_DAYS, noise = 2 * Math.sqrt(high.spread + low.spread), gap = high.avgDay - low.avgDay;
  // A different usual start time can explain the gap by itself.
  const hours = high.start !== null && low.start !== null && Math.abs(high.start - low.start) >= 60;
  return { strength: few ? 'few' : Math.abs(gap) <= noise ? 'even' : 'gap', hours };
}
