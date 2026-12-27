// Recorded trades for tick-by-tick replays. Never estimated from bars.
const SOURCES = { rithmic: 'Rithmic', recorded: 'Recorded on this PC', live: 'Live today' };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** One whole hour from the engine: memory, recordings, or Rithmic's history, which can take a while. */
async function engineHour(symbol, h, signal) {
  for (const until = Date.now() + 180000; ;) {
    const response = await fetch('http://127.0.0.1:17420/api/journal-feed/tick-hour?root=' + encodeURIComponent(symbol) + '&contract=&from=' + h + '&to=' + (h + 3600), { signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw Error(data.error || 'Recorded trades are unavailable.');
    if (data.pending && Date.now() < until) { await pause(1000); if (signal?.aborted) throw Error('Stopped'); continue; }
    if (!data.complete) throw Error((data.why || 'Every trade of this hour is not available') + '. No bar estimates substituted.');
    return { ticks: data.ticks, source: SOURCES[data.source] || data.source };
  }
}
export async function engineTicks(symbol, from, to, signal, progress = () => {}, hour = engineHour) {
  const ticks = [], from0 = from - from % 3600, sources = new Set();
  for (let h = from0; h < to; h += 3600) {
    progress(Math.round(100 * (h - from0) / (to - from0)));
    const data = await hour(symbol, h, signal);
    sources.add(data.source);
    for (const t of data.ticks) if (t[0] >= from * 1000 && t[0] < to * 1000) ticks.push(t);
  }
  return { ticks, source: [...sources].join(' + ') };
}
/** The journal's saved ticks, three hours at a time. */
export async function savedTicks(symbol, from, to, signal) {
  const ticks = [], sources = new Set();
  for (let a = from; a < to; a += 10800) {
    const response = await fetch('/api/candles/ticks?savedOnly=1&symbol=' + encodeURIComponent(symbol) + '&from=' + a + '&to=' + Math.min(to, a + 10800), { signal });
    if (!response.ok) throw Error('Recorded trades are unavailable.');
    const data = await response.json();
    if (!data.exact || data.hours?.none?.length || data.sources?.length !== 1) throw Error('One matching source with saved trades is required. No bar estimates substituted.');
    sources.add(data.sources[0]);
    for (const t of data.ticks) ticks.push(t);
  }
  if (sources.size !== 1) throw Error('One matching source with saved trades is required. No bar estimates substituted.');
  return { ticks, source: [...sources][0] };
}

/** A loader for many trades in a row: neighbouring trades share an hour, and an hour that failed is not asked for again. */
export function tickLoader(symbol, desktop, signal, hour = engineHour) {
  if (!desktop) return (from, to) => savedTicks(symbol, from, to, signal);
  const kept = new Map();
  const once = (root, h, s) => {
    if (!kept.has(h)) {
      const p = hour(root, h, s);
      p.catch(() => {});
      kept.set(h, p);
      // A busy hour can hold hundreds of thousands of trades: keep only what one long trade needs.
      if (kept.size > 8) kept.delete(kept.keys().next().value);
    }
    return kept.get(h);
  };
  return (from, to) => engineTicks(symbol, from, to, signal, undefined, once);
}
