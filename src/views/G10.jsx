// Macro → G10 Indicators: eight economies side by side — unemployment, inflation, the policy rate, the real policy
// rate and the 10-year yield — with the latest prints. FRED (OECD, ECB, BoE and national sources it republishes).
import { useMemo, useState } from 'react';
import { RefreshCw, TriangleExclamationPoint as TriangleAlert } from 'lucide-react';
import MacroSwitch from '../components/MacroSwitch';
import { SeriesHead, SeriesModal } from './MacroSeries';
import { Seg } from '../components/ui';
import { LineChart, PALETTE } from '../components/MacroCharts';
import { useStore } from '../store/store';
import { freqOf, valueAt, isoDay, rangeFrom, fmtValue, difference, monthly, seriesDef } from '../lib/fredSeries';
import { metaOf } from '../lib/seriesMeta';
import { useSeries } from '../lib/useSeries';
import { MONTHS } from '../lib/stats';

// each cell: candidate series, first one with a print in the last ~9 months wins
const COUNTRIES = [
  { c: 'USA', flag: '🇺🇸', un: ['UNRATE'], cpi: ['CPIAUCSL'], rate: ['DFEDTARU'], y10: ['DGS10'] },
  { c: 'Canada', flag: '🇨🇦', un: ['LRHUTTTTCAM156S'], cpi: ['CPALTT01CAM659N'], rate: ['IRSTCI01CAM156N'], y10: ['IRLTLT01CAM156N'] },
  { c: 'Germany', flag: '🇩🇪', un: ['LRHUTTTTDEM156S'], cpi: ['CPALTT01DEM659N', 'CP0000EZ19M086NEST'], rate: ['ECBDFR'], y10: ['IRLTLT01DEM156N'] },
  { c: 'UK', flag: '🇬🇧', un: ['LRHUTTTTGBM156S'], cpi: ['CPALTT01GBM659N'], rate: ['IRSTCI01GBM156N', 'IUDSOIA'], y10: ['IRLTLT01GBM156N'] },
  { c: 'Japan', flag: '🇯🇵', un: ['LRHUTTTTJPM156S'], cpi: ['CPALTT01JPM659N'], rate: ['IRSTCI01JPM156N'], y10: ['IRLTLT01JPM156N'] },
  { c: 'Australia', flag: '🇦🇺', un: ['LRHUTTTTAUM156S'], cpi: ['CPALTT01AUQ659N'], rate: ['IRSTCI01AUM156N'], y10: ['IRLTLT01AUM156N'] },
  { c: 'New Zealand', flag: '🇳🇿', un: ['LRHUTTTTNZQ156S'], cpi: ['CPALTT01NZQ659N'], rate: ['IRSTCI01NZM156N'], y10: ['IRLTLT01NZM156N'] },
  { c: 'Switzerland', flag: '🇨🇭', un: ['LRHUTTTTCHQ156S'], cpi: ['CPALTT01CHM659N'], rate: ['IRSTCI01CHM156N'], y10: ['IRLTLT01CHM156N'] },
];
const COLS = [
  { k: 'un', label: 'Unemployment', name: 'Unemployment' },
  { k: 'cpi', label: 'Inflation (CPI YoY)', name: 'CPI' },
  { k: 'rate', label: 'Policy rate', name: 'Policy rate' },
  { k: 'real', label: 'Real policy rate', name: 'Real rate', tip: 'Policy rate minus inflation. Above zero = policy is restrictive.' },
  { k: 'y10', label: '10Y yield', name: '10Y yield' },
];
const FROM = isoDay(Date.now() - 6 * 366 * 86400000);
const STALE = 280 * 86400000;
const fmtDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}, ${y}`; };

function cell(series, ids) {
  for (const id of ids) {
    const s = series[id];
    const o = s?.obs;
    if (!o?.length || Date.now() - Date.parse(o[o.length - 1][0]) > STALE) continue;
    const [date, v] = o[o.length - 1];
    const f = freqOf(o);
    const prev = f === 'd' || f === 'w' ? valueAt(o, isoDay(Date.parse(date) - 91 * 86400000)) : o.length > 1 ? o[o.length - 2][1] : null;
    const prevDate = f === 'd' || f === 'w' ? null : o[o.length - 2]?.[0];
    return { id, s, date, v, prev, d: prev == null ? null : v - prev, win: f === 'd' || f === 'w' ? '3M' : 'prev', prevDate };
  }
  return null;
}
/** the newest figure any of these had, for a cell too old to show as current */
const lastSeen = (series, ids) => ids.map((id) => series[id]?.obs?.[series[id].obs.length - 1]?.[0]).filter(Boolean).sort().pop() || null;
const monthOf = (d) => `${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;

// the currency each economy trades in, and how FRED quotes it against the dollar
const FX = { Canada: 'DEXCAUS', Germany: 'DEXUSEU', UK: 'DEXUSUK', Japan: 'DEXJPUS', Australia: 'DEXUSAL', 'New Zealand': 'DEXUSNZ', Switzerland: 'DEXSZUS' };
/** Two economies' rates apart, beside the currency between them. */
function RateGap({ series }) {
  const { state, setSetting } = useStore();
  const cfg = state.settings.g10Gap || {};
  const a = COUNTRIES.find((c) => c.c === cfg.a) || COUNTRIES[0], b = COUNTRIES.find((c) => c.c === cfg.b && c.c !== a.c) || COUNTRIES.find((c) => c.c !== a.c && c.c === 'Germany') || COUNTRIES[1];
  const kind = cfg.kind || 'y10';
  const set = (p) => setSetting('g10Gap', (c) => ({ ...(c || {}), ...p }));
  const best = (co) => co[kind].map((id) => series[id]).filter((x) => x?.obs?.length).sort((x, y) => y.obs[y.obs.length - 1][0].localeCompare(x.obs[x.obs.length - 1][0]))[0];
  const A = best(a), B = best(b);
  const gap = useMemo(() => (A && B ? difference(monthly(A.obs), monthly(B.obs)) : []), [A, B]);
  const fxId = a.c === 'USA' ? FX[b.c] : b.c === 'USA' ? FX[a.c] : null;
  const fx = useMemo(() => (fxId ? monthly(series[fxId]?.obs || []).filter((x) => gap.length && x[0] >= gap[0][0]) : []), [series, fxId, gap]);
  const last = gap[gap.length - 1], year = last && gap.find((x) => x[0] >= `${+last[0].slice(0, 4) - 1}${last[0].slice(4)}`);
  const pick = (k, cur, other) => <select className="select" style={{ width: 150 }} value={cur} onChange={(e) => set({ [k]: e.target.value })}>{COUNTRIES.filter((c) => c.c !== other).map((c) => <option key={c.c} value={c.c}>{c.flag} {c.c}</option>)}</select>;
  return (
    <div className="card card-pad" style={{ marginTop: 14 }}>
      <div className="row gap8 wrap" style={{ marginBottom: 10 }}>
        <b>Rate difference</b>{pick('a', a.c, b.c)}<span className="muted">minus</span>{pick('b', b.c, a.c)}
        <Seg value={kind} onChange={(v) => set({ kind: v })} options={[{ value: 'y10', label: '10-year yield' }, { value: 'rate', label: 'Policy rate' }]} />
        <span className="grow" />{last && <span><b>{last[1] > 0 ? '+' : ''}{last[1].toFixed(2)} pp</b> <span className="muted">in {monthOf(last[0])}{year && year[0] !== last[0] ? `, ${year[1] > 0 ? '+' : ''}${year[1].toFixed(2)} a year before` : ''}</span></span>}
      </div>
      {gap.length > 1 ? <LineChart dual={fx.length > 1} lines={[{ id: 'gap', label: `${a.c} minus ${b.c}`, def: { unit: 'pct', sign: true }, obs: gap, color: PALETTE[0] }, ...(fx.length > 1 ? [{ id: 'fx', label: seriesDef(fxId).label, def: seriesDef(fxId), obs: fx, color: PALETTE[1] }] : [])]} height={250} zeroLine={fx.length < 2} /> : <div className="ec-empty">No months where both have a figure.</div>}
      <p className="muted g10-note">Monthly averages, only for months both have published. Yields are each country’s own, in its own currency: the gap isn’t what a dollar investor would earn, because the currency moves too.{fxId ? ` ${metaOf(fxId).units}.` : ''}{b.c === 'Germany' || a.c === 'Germany' ? ' Germany uses the ECB’s rate and the euro.' : ''}</p>
    </div>
  );
}
function delta(k, c, cpiV) {
  if (!c || c.d == null) return { text: '—', cls: 'muted' };
  const dp = k === 'un' || k === 'cpi' ? 1 : 2;
  const d = Math.round(c.d * 10 ** dp) / 10 ** dp;
  const pp = d === 0 ? 'unch.' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(dp)}pp`;
  if (k === 'un') return { text: `${pp} · ${d > 0 ? 'rising' : d < 0 ? 'falling' : 'steady'}`, cls: d > 0 ? 'neg' : d < 0 ? 'pos' : 'muted' };
  if (k === 'cpi') { const closer = Math.abs(c.v - 2) < Math.abs(c.prev - 2); return { text: `${pp} · ${d === 0 ? 'steady' : closer ? 'to target' : 'off target'}`, cls: d === 0 ? 'muted' : closer ? 'pos' : 'neg' }; }
  if (k === 'rate') return { text: `${pp} · ${d > 0 ? 'hiking' : d < 0 ? 'cutting' : 'on hold'}`, cls: d > 0 ? 'neg' : d < 0 ? 'pos' : 'muted' };
  if (k === 'real') return { text: c.v > 0 ? 'restrictive' : 'accommodative', cls: c.v > 0 ? 'neg' : 'pos' };
  return { text: `${pp} · ${d > 0 ? 'rising' : d < 0 ? 'falling' : 'steady'}`, cls: 'muted' };
}

export default function G10() {
  const ids = useMemo(() => [...new Set(COUNTRIES.flatMap((c) => [...c.un, ...c.cpi, ...c.rate, ...c.y10]).concat(Object.values(FX)))], []);
  const { series, loading, error, refreshing, reload } = useSeries(ids, FROM);
  const [open, setOpen] = useState(null);
  const rows = COUNTRIES.map((co) => {
    const un = cell(series, co.un), cpi = cell(series, co.cpi), rate = cell(series, co.rate), y10 = cell(series, co.y10);
    const real = cpi && rate ? { v: rate.v - cpi.v, d: 0, real: true, tip: `Policy rate (${fmtDay(rate.date)}) minus inflation (${monthOf(cpi.date)})` } : null;
    return { ...co, cells: { un, cpi, rate, real, y10 } };
  });
  const releases = rows.flatMap((r) => ['un', 'cpi', 'rate', 'y10'].map((k) => r.cells[k] && { country: r.c, flag: r.flag, k, ...r.cells[k] }).filter(Boolean))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12);
  const latest = releases[0]?.date;
  const fiveY = rangeFrom('5Y');
  const view = open && series[open] ? { ...series[open], view: series[open].obs.filter((r) => r[0] >= fiveY) } : null;

  return (
    <div className="page ms-page g10-page">
      <SeriesHead title={<MacroSwitch current="g10" />} desc="Eight economies side by side. FRED where it publishes current data (OECD, ECB and Bank of England series it carries); a cell shows n/a when there’s no current public series." chips={[['Economies', COUNTRIES.length], ['Indicators', COLS.length], ['Source', 'FRED'], ['Latest print', latest ? fmtDay(latest) : '—']]}>
        <button className="icon-btn" onClick={reload} title="Reload"><RefreshCw size={16} className={refreshing ? 'spin' : ''} /></button>
      </SeriesHead>
      {error && <div className="ec-warn"><TriangleAlert size={15} /> {error}</div>}
      {loading ? <div className="ec-empty">Loading {ids.length} series from FRED… (the first time takes a few seconds)</div> : (
        <>
          <div className="tbl-wrap card">
            <table className="tbl g10-tbl">
              <thead><tr><th>Country</th>{COLS.map((c) => <th key={c.k} title={c.tip}>{c.label}</th>)}</tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.c}>
                    <td><span className="g10-flag">{r.flag}</span> {r.c}</td>
                    {COLS.map((col) => {
                      const c = r.cells[col.k];
                      if (!c) { const old = r[col.k] && lastSeen(series, r[col.k]); return <td key={col.k} className="g10-cell muted" title={old ? 'The source hasn’t published a newer figure, so an old one isn’t shown as current' : undefined}>n/a<small>{old ? `ends ${monthOf(old)}` : '—'}</small></td>; }
                      const euro = c.id === 'CP0000EZ19M086NEST';
                      const dl = delta(col.k, c);
                      const clickable = !c.real;
                      return (
                        <td key={col.k} className={`g10-cell ${clickable ? 'click' : ''}`} onClick={() => clickable && setOpen(c.id)} title={clickable ? `${c.s.def.label} — ${fmtDay(c.date)}. Click for 5-year history.` : c.tip}>
                          <b className={col.k === 'real' ? dl.cls : ''}>{c.v.toFixed(col.k === 'un' || col.k === 'cpi' ? 1 : 2)}%</b>
                          <small className={dl.cls}>{dl.text}</small>
                          {!c.real && <small className="muted">{euro ? 'euro area, ' : ''}{monthOf(c.date)}</small>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted g10-note">Click any cell for its 5-year history. The month under each figure is the period it covers, so rows aren’t always from the same month. Green = easier conditions: lower unemployment, inflation moving toward 2%, a falling policy rate. Changes are against the previous print (3 months for daily rates).</p>
          <RateGap series={series} />
          <div className="card g10-rel" style={{ marginTop: 14 }}>
            <div className="g10-rel-head"><b>Recent releases</b><span className="muted"> · latest prints</span></div>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Date</th><th>Country</th><th>Release</th><th className="r">Latest</th><th className="r">Previous</th></tr></thead>
                <tbody>
                  {releases.map((x) => (
                    <tr key={`${x.country}-${x.k}`} onClick={() => setOpen(x.id)} className="click">
                      <td className="no-i18n">{x.date}</td><td>{x.flag} {x.country}</td><td>{COLS.find((c) => c.k === x.k).name}</td>
                      <td className="r"><b>{fmtValue(x.s.def, x.v)}</b></td><td className="r muted">{x.prev == null ? '—' : fmtValue(x.s.def, x.prev)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      <div className="muted ec-source">Source: FRED®, Federal Reserve Bank of St. Louis — OECD Main Economic Indicators, ECB, Bank of England and national statistics. Not financial advice.</div>
      <SeriesModal id={open} s={view} range="5Y" onRange={null} onClose={() => setOpen(null)} />
    </div>
  );
}
