// Macro → Comparator: overlay any series against any other on one chart — rebased to 100, as z-scores, min-max, or
// raw on two axes — including CFTC net positioning. Remembers what you last compared.
import { useMemo, useState } from 'react';
import { Plus, X, Search, RefreshCw, Star, Download, Bookmark } from 'lucide-react';
import MacroSwitch from '../components/MacroSwitch';
import { Seg, Popover } from '../components/ui';
import { LineChart, PALETTE } from '../components/MacroCharts';
import { SeriesHead, saveCsv } from './MacroSeries';
import { useStore } from '../store/store';
import { useMacro } from '../lib/macro';
import { PRICE_IN, inDollars, priceIn, SERIES, PICK_GROUPS, RANGES, rangeFrom, seriesDef, stats, fmtValue, fmtChange, pairReturns, pearson, corrRange, cotLine, difference, commonStart, freqOf, FREQ_LABEL, MIN_PAIRS } from '../lib/fredSeries';
import { metaOf, overdue, toCsv } from '../lib/seriesMeta';
import { fmtDate } from '../lib/stats';
import { useSeries } from '../lib/useSeries';
import { useWatch } from '../lib/macroWatch';

const PRESETS = [
  ['10Y vs S&P 500', ['DGS10', 'SP500']], ['HY spread vs VIX', ['BAMLH0A0HYM2', 'VIXCLS']], ['Net liquidity vs S&P 500', ['NETLIQ', 'SP500']],
  ['Fed balance sheet vs S&P 500', ['WALCL', 'SP500']], ['Brent vs WTI', ['DCOILBRENTEU', 'DCOILWTICO']], ['M2 vs CPI YoY', ['M2SL', 'CPIAUCSL']],
  ['2s10s vs S&P 500', ['T10Y2Y', 'SP500']], ['Dollar vs gold specs', ['DTWEXBGS', 'cot:GC']], ['Euro specs vs EUR/USD', ['cot:6E', 'DEXUSEU']],
  ['Real yield vs Nasdaq', ['DFII10', 'NASDAQCOM']],
];
const MODES = [{ value: 'index', label: 'Index 100' }, { value: 'z', label: 'Z-score' }, { value: 'minmax', label: 'Min-max' }, { value: 'raw', label: 'Off' }, { value: 'diff', label: 'Difference' }];
const COT_KEYS = [['Indices', ['ES', 'NQ', 'YM', 'RTY', 'VX']], ['Rates', ['ZT', 'ZF', 'ZN', 'ZB']], ['FX', ['DX', '6E', '6J', '6B', '6A', '6C', '6S', '6N', '6M']], ['Metals', ['GC', 'SI', 'HG', 'PL']], ['Energy', ['CL', 'NG']], ['Crypto', ['BTC', 'ETH']], ['Grains', ['ZC', 'ZS', 'ZW']]];

export function AddSeries({ have, onAdd, cotLabels = {}, cot = true, max = 8, only = null }) {
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  const all = [
    ...PICK_GROUPS.map((g) => ({ title: g.title, items: g.ids.map((id) => [id, SERIES[id].label]) })),
    { title: 'All FRED series', items: Object.entries(SERIES).filter(([id, d]) => !d.src && !PICK_GROUPS.some((g) => g.ids.includes(id))).map(([id, d]) => [id, d.label]) },
    ...(cot ? COT_KEYS : []).map(([g, keys]) => ({ title: `Positioning · ${g}`, items: keys.map((k) => [`cot:${k}`, `${cotLabels[k] || k} — specs net`]) })),
  ].map((g) => ({ ...g, items: g.items.filter(([id, l]) => !have.includes(id) && (!only || only(id)) && (!ql || l.toLowerCase().includes(ql) || id.toLowerCase().includes(ql))) })).filter((g) => g.items.length);
  return (
    <Popover width={340} portal trigger={({ toggle }) => <button className="btn sm" onClick={toggle} disabled={have.length >= max}><Plus size={14} /> Add series</button>}>
      {(close) => (
        <div className="cmp-add">
          <label className="ec-search"><Search size={15} /><input autoFocus className="input" placeholder="Search series" value={q} onChange={(e) => setQ(e.target.value)} /></label>
          <div className="cmp-add-list">
            {all.map((g) => (
              <div key={g.title}>
                <div className="cmp-add-g">{g.title}</div>
                {g.items.map(([id, l]) => <button key={id} className="pop-item" onClick={() => { onAdd(id); close(); setQ(''); }}><span className="grow">{l}</span><small className="muted">{id.replace('cot:', '')}</small></button>)}
              </div>
            ))}
            {!all.length && <div className="muted" style={{ padding: 12 }}>Nothing matches.</div>}
          </div>
        </div>
      )}
    </Popover>
  );
}

export default function Comparator() {
  const { state, setSetting } = useStore();
  const w = useWatch();
  const cfg = state.settings.macroCompare || {};
  const ids = cfg.ids?.length ? cfg.ids : ['DGS10', 'SP500'];
  const range = cfg.range || '2Y', mode = cfg.mode || 'index';
  const set = (patch) => setSetting('macroCompare', (c) => ({ ...(c || {}), ids, range, mode, ...patch }));
  const from = rangeFrom(range);
  const fredIds = ids.filter((id) => !id.startsWith('cot:'));
  const cotIds = ids.filter((id) => id.startsWith('cot:'));
  const ccy = PRICE_IN[cfg.ccy] && ids.some(inDollars) ? cfg.ccy : null;
  const { series, loading, refreshing, reload } = useSeries(ccy ? [...new Set([...fredIds, PRICE_IN[ccy][0]])] : fredIds, from);
  const cot = useMacro('/api/macro/cot'); // also names the positioning series in the picker
  const cotLabels = useMemo(() => Object.fromEntries((cot.data?.markets || []).map((m) => [m.key, m.label])), [cot.data]);
  const baskets = state.settings.macroBaskets || [];
  const byRelease = cfg.cotDay !== 'position';
  const [naming, setNaming] = useState(null);
  const lines = ids.map((id, k) => {
    if (id.startsWith('cot:')) {
      const m = cot.data?.markets?.find((x) => x.key === id.slice(4));
      const obs = cotLine(m?.rows, cot.data?.published, byRelease).filter((r) => !from || r[0] >= from);
      return { id, label: `${m?.label || id.slice(4)} specs net`, def: { label: `${m?.label || id.slice(4)} — specs net`, unit: 'num', dp: 0 }, obs, all: obs, color: PALETTE[k % PALETTE.length] };
    }
    const s = series[id];
    if (ccy && inDollars(id)) {
      const all = priceIn(s?.obs || [], series[PRICE_IN[ccy][0]]?.obs || [], PRICE_IN[ccy][1]), def = seriesDef(id), label = `${def.label.replace(/ \(\$[^)]*\)/, '')} in ${ccy}`;
      return { id, label, def: { ...def, label, unit: 'num', dp: def.dp ?? 2 }, obs: all.filter((r) => !from || r[0] >= from), all, color: PALETTE[k % PALETTE.length] };
    }
    return { id, label: seriesDef(id).label, def: seriesDef(id), obs: s?.view || [], all: s?.obs || [], color: PALETTE[k % PALETTE.length] };
  });
  const presetOn = PRESETS.find(([, p]) => p.join() === ids.join())?.[0];
  const corr = lines.slice(1).map((l) => { const p = pairReturns(lines[0].obs, l.obs, lines[0].def, l.def); return { r: pearson(p.a, p.b, MIN_PAIRS), n: p.a.length }; });
  const same = lines.length === 2 && lines[0].def.unit === lines[1].def.unit;
  const gap = useMemo(() => (mode === 'diff' && same ? difference(lines[0].obs, lines[1].obs) : []), [mode, same, lines[0]?.obs, lines[1]?.obs]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = commonStart(lines.map((l) => l.obs));
  const below = mode === 'index' ? lines.filter((l) => l.obs.some((r) => r[1] <= 0)) : [];
  const saved = baskets.find((b) => b.ids.join() === ids.join() && (b.ccy || null) === ccy);
  const saveBasket = () => { const name = naming?.trim(); if (name) setSetting('macroBaskets', (c) => [...(c || []).filter((b) => b.name !== name), { name, ids, mode, ccy: ccy || undefined }]); setNaming(null); };

  return (
    <div className="page ms-page cmp-page">
      <SeriesHead title={<MacroSwitch current="compare" />} desc="Overlay any series against any other on one chart. Rebase to 100 at the start of the range, switch to z-scores or min-max, or turn normalisation off to see two series on their own axes." chips={[['Series', ids.length], ['Range', range], ['Normalisation', MODES.find((m) => m.value === mode).label], ['Sources', cotIds.length ? 'FRED · CFTC' : 'FRED']]}>
        <button className="icon-btn" onClick={() => { reload(); cot.reload(); }} title="Reload"><RefreshCw size={16} className={refreshing ? 'spin' : ''} /></button>
      </SeriesHead>
      <div className="cmp-presets">
        {PRESETS.map(([l, p]) => <button key={l} className={`chip ${presetOn === l ? 'on' : ''}`} onClick={() => set({ ids: p })}>{l}</button>)}
      </div>
      <div className="cmp-presets">
        {baskets.map((b) => <span key={b.name} className={`chip ${saved?.name === b.name ? 'on' : ''}`}><button className="chip-in" onClick={() => set({ ids: b.ids, mode: b.mode || mode, ccy: b.ccy })}>{b.name}</button><button className="chip-in" title={`Delete ${b.name}`} onClick={() => setSetting('macroBaskets', (c) => (c || []).filter((x) => x.name !== b.name))}><X size={11} /></button></span>)}
        {naming == null ? !saved && <button className="btn sm" onClick={() => setNaming('')}><Bookmark size={13} /> Save this basket</button>
          : <form className="row gap6" onSubmit={(e) => { e.preventDefault(); saveBasket(); }}><input className="input" autoFocus placeholder="Name it" value={naming} onChange={(e) => setNaming(e.target.value)} style={{ height: 30, width: 180 }} /><button className="btn sm primary" disabled={!naming.trim()}>Save</button><button type="button" className="btn sm" onClick={() => setNaming(null)}>Cancel</button></form>}
      </div>
      <div className="card card-pad cmp-card">
        <div className="cmp-bar">
          <div className="cmp-picked">
            {lines.map((l) => (
              <span key={l.id} className="cmp-pill"><i style={{ background: l.color }} />{l.label}{ids.length > 1 && <button className="icon-btn" onClick={() => set({ ids: ids.filter((x) => x !== l.id) })} title="Remove"><X size={12} /></button>}</span>
            ))}
            <AddSeries have={ids} onAdd={(id) => set({ ids: [...ids, id] })} cotLabels={cotLabels} />
          </div>
          <div className="row gap8 wrap">
            {ids.some(inDollars) && <select className="select" style={{ width: 'auto' }} aria-label="Priced in" title="Which currency dollar prices are shown in" value={ccy || 'USD'} onChange={(e) => set({ ccy: e.target.value === 'USD' ? undefined : e.target.value })}>{['USD', ...Object.keys(PRICE_IN)].map((c) => <option key={c} value={c}>In {c}</option>)}</select>}
            <Seg value={range} onChange={(v) => set({ range: v })} options={RANGES} />
            <Seg value={mode} onChange={(v) => set({ mode: v })} options={MODES} />
            <button className="icon-btn" title="Save these figures as a spreadsheet" onClick={() => saveCsv('comparison', toCsv(lines.map((l) => ({ id: l.id, label: l.label, obs: l.obs })), { range, source: cotIds.length ? 'FRED, Federal Reserve Bank of St. Louis; CFTC' : undefined }))}><Download size={16} /></button>
          </div>
        </div>
        {loading && !lines.some((l) => l.obs.length) ? <div className="ec-empty">Loading…</div> : (
          mode === 'diff' ? (same ? <LineChart lines={[{ id: 'gap', label: `${lines[0].label} minus ${lines[1].label}`, def: { ...lines[0].def, sign: true }, obs: gap, color: PALETTE[0] }]} height={380} zeroLine /> : <div className="ec-empty">A difference needs exactly two series in the same unit, such as two yields.</div>)
            : <LineChart lines={lines} mode={mode} dual={mode === 'raw'} height={380} zeroLine={mode === 'z'} />
        )}
        <div className="muted cmp-mode-note">
          {mode === 'index' && <>Every line is 100 on {start ? fmtDate(start) : 'the first shared day'}, the first day they all have a figure.{below.length > 0 && <span className="warn"> {below.map((l) => l.label).join(', ')} {below.length > 1 ? 'reach' : 'reaches'} zero or below, so a 100-based line misleads. Use Z-score or Off.</span>}</>}
          {mode === 'diff' && same && 'The first minus the second, only where both have a figure. A daily and a monthly series meet at monthly averages.'}
          {cotIds.length > 0 && <label className="row gap6" style={{ marginTop: 6 }}>Positions are drawn on <Seg value={byRelease ? 'release' : 'position'} onChange={(v) => set({ cotDay: v })} options={[{ value: 'release', label: 'The day published' }, { value: 'position', label: 'The day held' }]} /></label>}
          {ccy && <div>Dollar prices and US indexes are turned into {ccy} at each day’s Federal Reserve rate, or the last one within a week. Rates, spreads and positions stay as they are.</div>}
          {mode === 'z' && 'Each series as standard deviations from its own average over the range.'}
          {mode === 'minmax' && 'Each series scaled from 0 (its low) to 100 (its high) over the range.'}
          {mode === 'raw' && (ids.length === 2 ? 'Raw values, each series on its own axis.' : 'Raw values on one axis — with two series each gets its own.')}
        </div>
      </div>
      <div className="tbl-wrap card" style={{ marginTop: 14 }}>
        <table className="tbl cmp-tbl">
          <thead><tr><th>Series</th><th className="r">Latest</th><th className="r">Last print</th><th className="r">Change over {range}</th><th className="r">Range low</th><th className="r">Range high</th><th className="r" title={`Correlation of changes with ${lines[0]?.label}, on the days both have a figure`}>Corr. with first</th><th /></tr></thead>
          <tbody>
            {lines.map((l, k) => {
              const st = stats(l.all);
              const first = l.obs[0]?.[1], last = l.obs[l.obs.length - 1]?.[1];
              const vals = l.obs.map((r) => r[1]);
              const pctChg = first && last != null && l.def.unit !== 'pct' && first > 0 ? `${((last / first - 1) * 100).toFixed(1)}%` : null;
              return (
                <tr key={l.id}>
                  <td title={metaOf(l.id)?.units}><span className="cmp-dot" style={{ background: l.color }} />{l.label}<div className="muted cmp-units">{metaOf(l.id)?.units}{st ? ` · ${FREQ_LABEL[freqOf(l.all)]}` : ''}</div></td>
                  <td className="r"><b>{fmtValue(l.def, st?.v)}</b></td>
                  <td className={`r ${st && overdue(l.id, st.date, st.freq) ? 'warn' : 'muted'}`}>{st ? fmtDate(st.date) : '—'}</td>
                  <td className="r">{first != null && last != null ? (pctChg ? <span className={last >= first ? 'pos' : 'neg'}>{last >= first ? '+' : ''}{pctChg}</span> : fmtChange(l.def, last - first)) : '—'}</td>
                  <td className="r muted">{vals.length ? fmtValue(l.def, Math.min(...vals)) : '—'}</td>
                  <td className="r muted">{vals.length ? fmtValue(l.def, Math.max(...vals)) : '—'}</td>
                  <td className="r">{k === 0 ? <span className="muted">—</span> : (() => { const c = corr[k - 1], g = corrRange(c.r, c.n); return c.r == null ? <span className="muted" title={`${c.n} shared changes, at least ${MIN_PAIRS} are needed`}>too few</span> : <span title={`${c.n} shared changes. Likely between ${g[0].toFixed(2)} and ${g[1].toFixed(2)}`}><b className={Math.abs(c.r) < 0.005 ? 'muted' : c.r > 0 ? 'pos' : 'neg'}>{(Math.abs(c.r) < 0.005 ? 0 : c.r).toFixed(2)}</b> <small className="muted">n {c.n}</small></span>; })()}</td>
                  <td className="r">{!l.id.startsWith('cot:') && <button className={`icon-btn ms-pin ${w.has(l.id) ? 'on' : ''}`} onClick={() => w.toggle(l.id)} title={w.has(l.id) ? 'Unpin' : `Pin to ${w.list.name}`}><Star size={14} /></button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="muted ec-source">Sources: FRED®, Federal Reserve Bank of St. Louis{cotIds.length ? '; CFTC Commitments of Traders (large speculators’ net position)' : ''}. Not financial advice.</div>
    </div>
  );
}
