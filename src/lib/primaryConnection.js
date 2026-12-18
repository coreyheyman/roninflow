// Which connection the header's status pill shows: the journal's primary connection, not always ATAS.
// Candidates are ATAS (its Journal Sync add-on) and every platform that has sent the connector inbox anything
// (RoninFlowX, NinjaTrader, Quantower, MetaTrader…), plus RoninFlowX when the journal runs inside it.
// A live one beats one that's gone quiet; among those, the platform picked as the price-data source in Settings,
// then the one that sent a trade most recently (stable, so two live platforms don't take turns), then the newest
// heartbeat. With nothing heard yet, the platform picked during setup.
export const LIVE_MS = 90_000;

const time = (v) => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : 0; };

/**
 * @param {object} p
 * @param {object} [p.atas] { used, live, heartbeatAt, lastTradeAt }
 * @param {object} [p.sources] connector inbox sources: { id: { heartbeat: { at }, lastSeen, lastFill?, trades } }
 * @param {string} [p.chosen] the price-data platform from Settings ('any' = none)
 * @param {string[]} [p.platforms] platforms picked in setup
 * @param {boolean} [p.insideRfx] running inside RoninFlowX's desktop app
 * @returns {{ id, live, heardAt } | null}
 */
export function primaryConnection({ atas, sources = {}, chosen, platforms = [], insideRfx = false, now = Date.now() } = {}) {
  const list = [];
  if (atas?.used) {
    const heardAt = time(atas.heartbeatAt);
    list.push({ id: 'atas', live: !!atas.live, heardAt, tradeAt: time(atas.lastTradeAt) });
  }
  for (const [id, s] of Object.entries(sources || {})) {
    if (!s || id === 'atas') continue;
    const heardAt = Math.max(time(s.heartbeat?.at), time(s.lastSeen));
    list.push({ id, live: !!heardAt && now - heardAt < LIVE_MS, heardAt, tradeAt: time(s.lastFill || s.lastTrade) });
  }
  if (insideRfx && !list.some((c) => c.id === 'roninflowx')) list.push({ id: 'roninflowx', live: false, heardAt: 0, tradeAt: 0 });
  if (!list.length) {
    const picked = platforms.find(Boolean);
    return picked ? { id: picked, live: false, heardAt: 0 } : null;
  }
  const pick = chosen && chosen !== 'any' ? chosen : null;
  list.sort((a, b) => (b.live - a.live) || ((b.id === pick) - (a.id === pick)) || (insideRfx ? (b.id === 'roninflowx') - (a.id === 'roninflowx') : 0)
    || (b.tradeAt - a.tradeAt) || (b.heardAt - a.heardAt));
  const { id, live, heardAt } = list[0];
  return { id, live, heardAt };
}
