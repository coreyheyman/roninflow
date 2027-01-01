// Pure helpers shared by the browser importers and the server's connector inbox (no browser/Node APIs here).

// ---------- contract specs ----------
export const POINT_VALUES = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, EMD: 100,
  CL: 1000, MCL: 100, QM: 500, NG: 10000, QG: 2500, RB: 42000, HO: 42000,
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000, MHG: 2500, PL: 50, PA: 100,
  ZB: 1000, UB: 1000, ZN: 1000, TN: 1000, ZF: 1000, ZT: 2000,
  '6E': 125000, M6E: 12500, '6J': 12500000, '6B': 62500, M6B: 6250, '6A': 100000, M6A: 10000, '6C': 100000, '6S': 125000, '6N': 100000, '6M': 500000,
  ZC: 50, ZS: 50, ZW: 50, ZL: 600, ZM: 100, LE: 400, HE: 400, GF: 500,
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1, FDAX: 25, FDXM: 5, FDXS: 1, FESX: 10, FGBL: 1000,
};

/** "MESZ6", "MES 12-26", "MESZ2026@CME", "F.US.MESZ26" → "MES" */
export function rootSymbol(raw) {
  let s = String(raw || '').toUpperCase().trim();
  s = s.split('@')[0].split(':').pop().replace(/^F\.US\./, '').replace(/^\//, '');
  s = s.replace(/\s+\d{1,2}[-/]\d{2,4}$/, '').trim(); // "MES 12-26"
  s = s.split(/[\s.]/)[0];
  const m = s.match(/^([A-Z0-9]{1,5}?)([FGHJKMNQUVXZ])(\d{1,4})$/);
  if (m && (POINT_VALUES[m[1]] || m[1].length >= 2)) return m[1];
  return s;
}

/**
 * Pair fills into round-trip trades per account + contract (handles scaling and reversals).
 * openings: { 'account|contract': [{ qty, price, time }] } — positions that were already open before these fills
 * (qty > 0 long, < 0 short). With a price it becomes a trade like any other; without one, the fills that close it
 * are left out. { flat: true, time } says nothing was held just before `time`: a fill is missing, so whatever still
 * looked open then is left out. `cut` lists closing fills that had no opening to go with, `dropped` what `flat` left out.
 */
export function fillsToTrades(fills, { openings = {} } = {}) {
  const groups = {};
  for (const f of fills) (groups[`${f.account}|${f.contract}`] ||= []).push(f);
  const trades = [];
  const open = [], cut = [], dropped = [];
  for (const [key, list] of Object.entries(groups)) {
    list.sort((a, b) => a.time.localeCompare(b.time) || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }) || a.row - b.row);
    let held = 0; // a position from before, at an unknown price
    for (const o of openings[key] || []) {
      if (!o?.qty) continue;
      if (!(o.price > 0)) { held += o.qty; continue; }
      const first = list[0], f = { ...first, id: '', row: -1, side: Math.sign(o.qty), qty: Math.abs(o.qty), price: o.price, time: o.time || first.time, commission: 0, closes: undefined };
      const at = list.findIndex((x) => x.time >= f.time);
      list.splice(at < 0 ? list.length : at, 0, f);
    }
    let missing = null;
    const lost = (f, q) => { if (missing?.side !== Math.sign(q)) cut.push(missing = { account: f.account, contract: f.contract, root: f.root, side: Math.sign(q), qty: 0, first: f.time, last: f.time, price: f.price }); missing.qty += Math.abs(q); missing.last = f.time; };
    let pos = 0, cur = null;
    const start = (f, q) => { missing = null; cur = { f, dir: Math.sign(q), openQty: 0, openNot: 0, closeQty: 0, closeNot: 0, fees: 0, entry: f.time, exit: f.time, fills: 0, from: new Set() }; };
    const flats = (openings[key] || []).filter((o) => o?.flat).map((o) => o.time).sort();
    const clear = () => { if (cur) dropped.push({ since: cur.entry, last: cur.last }); pos = 0; cur = null; held = 0; };
    for (const f of list) {
      while (flats.length && flats[0] <= f.time) { flats.shift(); clear(); }
      let q = f.side * f.qty;
      const feePer = f.qty ? Math.abs(f.commission || 0) / f.qty : 0;
      if (held) { // this fill closes (or adds to) the position from before
        if (Math.sign(q) === Math.sign(held)) { held += q; continue; }
        const c = Math.min(Math.abs(q), Math.abs(held));
        held += Math.sign(q) * c; q -= Math.sign(q) * c;
        if (Math.abs(held) < 1e-9) held = 0;
        if (Math.abs(q) < 1e-9) continue;
      }
      // the exchange says this fill closed `closes` of an existing position — if we hold nothing, that position
      // was opened before the history we have, so that part is skipped instead of becoming a bogus new trade
      if (f.closes > 0 && pos === 0) { const skip = Math.min(f.closes, Math.abs(q)); lost(f, Math.sign(q) * skip); q -= Math.sign(q) * skip; if (Math.abs(q) < 1e-9) q = 0; }
      while (q !== 0) {
        // spot (cash) markets can't go short: a sell with nothing open closes coins/shares bought before the
        // history we have, so it's skipped rather than turned into a short trade
        if (f.spot && pos <= 0 && q < 0) { lost(f, q); break; }
        if (pos === 0) start(f, q);
        cur.fills++;
        cur.last = f.time;
        if (f.feeSource) cur.from.add(f.feeSource);
        if (Math.sign(q) === cur.dir) {
          const a = Math.abs(q);
          cur.openQty += a; cur.openNot += a * f.price; cur.fees += a * feePer; pos += q; q = 0;
          if (Math.abs(pos) < 1e-9) pos = 0;
        } else {
          const c = Math.min(Math.abs(q), Math.abs(pos));
          cur.closeQty += c; cur.closeNot += c * f.price; cur.fees += c * feePer; cur.exit = f.time;
          pos += Math.sign(q) * c; q -= Math.sign(q) * c;
          // fractional sizes (crypto, FX lots) leave float dust like 1e-17 — treat it as flat
          if (Math.abs(pos) < 1e-9) pos = 0;
          if (Math.abs(q) < 1e-9) q = 0;
          if (pos === 0) {
            const entryPrice = cur.openNot / cur.openQty, exitPrice = cur.closeNot / cur.closeQty;
            const mult = POINT_VALUES[cur.f.root];
            const gross = mult ? (exitPrice - entryPrice) * cur.dir * mult * cur.closeQty : NaN;
            trades.push({
              accountRaw: cur.f.account, symbol: cur.f.root, contract: cur.f.contract, direction: cur.dir > 0 ? 'Long' : 'Short',
              entry: cur.entry, exit: cur.exit, qty: cur.openQty, entryPrice: +entryPrice.toPrecision(10), exitPrice: +exitPrice.toPrecision(10),
              fees: +cur.fees.toFixed(2), gross, fills: cur.fills, needsMultiplier: !mult, ...(cur.from.size ? { feeFrom: [...cur.from].sort().join(',') } : {}),
            });
            cur = null;
          }
        }
      }
    }
    if (flats.length) clear();
    if (pos !== 0 && cur) open.push({ account: cur.f.account, contract: cur.f.contract, qty: pos, since: cur.entry, first: list[0].time, last: list[list.length - 1].time });
  }
  return { trades, open, cut, dropped };
}

/**
 * Where a fill is missing, for one market whose fills leave a position the broker says isn't there. The moment is the
 * one that makes the trades around it shortest: pairing past a missing fill turns the gaps between trades into trades.
 * Returns the time for a { flat: true, time } entry, or null.
 */
export function missingFillAt(fills, openings = []) {
  const { account, contract } = fills[0], key = `${account}|${contract}`, ms = (t) => Date.parse(t);
  const run = (extra) => fillsToTrades(fills, { openings: { [key]: [...openings, ...extra] } });
  const since = openings.filter((o) => o.flat).map((o) => o.time).sort().at(-1) || '';
  const times = [...new Set(fills.map((f) => f.time))].filter((t) => t > since).sort().slice(1);
  if (fills.length) times.push(new Date(Math.max(...fills.map((f) => ms(f.time))) + 1).toISOString());
  let best = null;
  for (const time of times) {
    const r = run([{ flat: true, time }]);
    if (r.open.length) continue;
    const cost = r.trades.reduce((s, t) => s + ms(t.exit) - ms(t.entry), 0) + r.dropped.reduce((s, d) => s + ms(d.last) - ms(d.since), 0);
    if (!best || cost < best.cost) best = { time, cost };
  }
  return best?.time ?? null;
}

/**
 * Where fills don't add up to whole trades, per account + contract:
 *   cut  — fills that closed a position whose opening isn't here (the broker said they were closing fills)
 *   open — a position left over at the end: still open, or its opening is missing, which pairs every fill after it
 *          the wrong way round. `likely` when leaving out that opening makes the trades far shorter.
 */
export function fillGaps(fills, openings = {}) {
  const { open, cut } = fillsToTrades(fills, { openings });
  const ms = (t) => Date.parse(t), held = (r, end) => r.trades.reduce((s, t) => s + ms(t.exit) - ms(t.entry), 0) + r.open.reduce((s, o) => s + ms(end) - ms(o.since), 0);
  const left = open.map((o) => {
    const key = `${o.account}|${o.contract}`, mine = fills.filter((f) => f.account === o.account && f.contract === o.contract);
    const as = fillsToTrades(mine, { openings }), other = fillsToTrades(mine, { openings: { [key]: [...(openings[key] || []), { qty: -o.qty }] } });
    return { ...o, kind: 'open', root: mine[0].root, likely: as.trades.length > 0 && other.trades.length > 0 && held(other, o.last) * 3 < held(as, o.last) };
  });
  return [...cut.map((c) => ({ ...c, kind: 'cut' })), ...left];
}

