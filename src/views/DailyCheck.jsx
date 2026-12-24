// Macro → Daily Check: today's macro regime read from five forces, what that environment usually asks for, whether
// the markets agree, and the releases this week that could change the picture.
import { useEffect, useMemo, useState } from 'react';
import { ArrowUp, ArrowDown, ChevronRight, Check, Minus, X, Hexagon, Info, RefreshCw, TriangleExclamationPoint as TriangleAlert } from 'lucide-react';
import { useStore } from '../store/store';
import { Seg } from '../components/ui';
import { isoDay, fmtValue, fmtChange, seriesDef, freqOf, rawIds, FREQ_LABEL } from '../lib/fredSeries';
import { useSeries, seriesAt } from '../lib/useSeries';
import { keptSince } from '../lib/vintage';
import { metaOf, overdue } from '../lib/seriesMeta';
import { homeInstant } from '../lib/lookBack';
import { IS_VIEWER } from '../lib/shareMode';
import { useMacro, countdown, FLAGS } from '../lib/macro';
import { FORCE_IDS, CONFIRM_ALL_IDS, readRegime, snapshotOf, snapshotDrift, confirmRead, confirmAssetRead, conditions, regimeHistory, hotCold, hotEffect, assetPlaybook, pushStrength, ASSETS as MARKETS, REGIMES, MIXED } from '../lib/regime';
import { wallClock, fmtTime12, MONTHS } from '../lib/stats';

const FROM = isoDay(Date.now() - 4 * 366 * 86400000);
const ALL = [...new Set([...FORCE_IDS, ...CONFIRM_ALL_IDS])];
const ASSETS = [{ value: 'general', label: 'General' }, { value: 'stocks', label: 'Stocks' }, { value: 'gold', label: 'Gold' }, { value: 'dollar', label: 'Dollar' }, { value: 'oil', label: 'Oil' }];
const AXES = ['growth', 'inflation', 'stress', 'policy', 'liquidity']; // clockwise from the top
const AXIS_LABEL = { growth: 'GROWTH', inflation: 'INFL', stress: 'STRESS', policy: 'POLICY', liquidity: 'LIQ' };
const DIR_CLS = { UP: 'up', DOWN: 'down', FLAT: 'flat' };
const BIAS_TONE = { bullish: 'pos', bearish: 'neg', neutral: 'muted' };
const biasLabel = (a) => (a.bias !== 'neutral' ? a.bias : a.score > 0 ? 'leaning bullish' : a.score < 0 ? 'leaning bearish' : 'neutral');
const PUSH = { 1: ['helps', 'pos'], '-1': ['hurts', 'neg'], 0: ['no effect', 'flat'] };
/** helps / hurts / steady (not moving) / little effect (moving, but it doesn't matter much for this market) */
const pushLabel = (p, dir) => (p > 0 ? 'helps' : p < 0 ? 'hurts' : dir === 'FLAT' ? 'steady' : 'little effect');
const fmtDay = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${MONTHS[m - 1]} ${dd}, ${y}`; };

function Radar({ now, then, tone, dots, mid = false }) {
  const S = 300, c = S / 2, R = 108;
  const pt = (i, r) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; };
  const poly = (vals) => vals.map((v, i) => pt(i, R * (0.14 + 0.86 * Math.max(0, Math.min(1, v)))).join(',')).join(' ');
  return (
    <svg viewBox={`0 0 ${S} ${S}`} className={`dc-radar tone-${tone}`} role="img" aria-label="Five forces, today and last week">
      {[0.25, 0.5, 0.75, 1].map((k) => <polygon key={k} points={AXES.map((_, i) => pt(i, R * k).join(',')).join(' ')} className="ring" />)}
      {mid && <polygon points={AXES.map((_, i) => pt(i, R * (0.14 + 0.86 * 0.5)).join(',')).join(' ')} className="mid" />}
      {AXES.map((a, i) => { const [x, y] = pt(i, R); return <line key={a} x1={c} y1={c} x2={x} y2={y} className="spoke" />; })}
      <polygon points={poly(then)} className="then" />
      <polygon points={poly(now)} className="now" />
      {now.map((v, i) => { const [x, y] = pt(i, R * (0.14 + 0.86 * v)); return dots ? <circle key={i} cx={x} cy={y} r="5" className={`pdot ${dots[i]}`} /> : <rect key={i} x={x - 3} y={y - 3} width="6" height="6" className="dot" />; })}
      {AXES.map((a, i) => { const [x, y] = pt(i, R + 22); return <text key={a} x={x} y={y + 4} textAnchor="middle">{AXIS_LABEL[a]}</text>; })}
    </svg>
  );
}

function Playbook({ ifs, then, ends }) {
  return (
    <div className="card dc-play">
      <div className="dc-play-row">
        <div className="dc-play-side">
          <span className="dc-k">If:</span>
          <ul>{ifs.length ? ifs.map((c) => <li key={c.k} className={c.ok === true ? 'ok' : c.ok === false ? 'bad' : 'no'}>{c.ok === true ? <Check size={14} /> : c.ok === false ? <X size={14} /> : <Minus size={14} />}{c.text}</li>) : <li className="no"><Minus size={14} />No force is pushing it either way</li>}</ul>
        </div>
        <span className="dc-play-arrow"><ChevronRight size={16} /></span>
        <div className="dc-play-side">
          <span className="dc-k">Then:</span>
          <ul>{then.map(([d, t]) => <li key={t} className={d}>{d === 'up' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}{t}</li>)}</ul>
        </div>
      </div>
      <div className="dc-play-ends">
        <span className="dc-k">Ends when</span>
        <div>{ends.map((e) => <span key={e}><Hexagon size={14} />{e}</span>)}</div>
      </div>
    </div>
  );
}

function ForcesTab({ read, history, asset, play, series, now }) {
  return (
    <>
      <div className="card dc-table-card">
        <div className="dc-card-head"><div><b>The five forces</b><p className="muted">Which forces are pushing, and in which direction?</p></div></div>
        <div className="tbl-wrap">
          <table className="tbl dc-tbl">
            <thead><tr><th>Force</th><th className="r">Latest</th><th className="r" title="A week for daily and weekly figures. Monthly ones: against the print before">Change</th><th>Position in 1Y range</th><th className="r">Direction</th><th className="r">State</th>{play && <th className="r">For {MARKETS[asset].name}</th>}</tr></thead>
            <tbody>
              {read.forces.map((f) => {
                const def = seriesDef(f.id), fq = freqOf(series[f.id]?.obs);
                if (!f.now) return <tr key={f.key}><td><div className="col"><b>{f.label}</b><small className="muted">{f.desc}</small></div></td><td className="r warn" colSpan={play ? 6 : 5}>No figure{series[f.id]?.error ? `: ${series[f.id].error}` : ' yet'}. Left out of the read.</td></tr>;
                const late = overdue(f.id, f.now.date, fq, now);
                return (
                  <tr key={f.key}>
                    <td><div className="col"><b>{f.label}</b><small className="muted">{f.desc}</small><small className={late ? 'warn' : 'muted'} title={metaOf(f.id)?.revised}>{FREQ_LABEL[fq]} figure for {fq === 'm' ? fmtDay(f.now.date).replace(/ \d+,/, '') : fmtDay(f.now.date)}{late ? ', later than usual for a new one' : ''}</small></div></td>
                    <td className="r"><b>{fmtValue(def, f.now.v)}</b></td>
                    <td className="r">{fmtChange(def, f.now.week)}<div className="muted" style={{ fontSize: 11 }}>{fq === 'd' || fq === 'w' ? '1 week' : 'vs prior print'}</div></td>
                    <td><span className="dc-range"><i style={{ left: `${f.now.pos * 100}%` }} /></span></td>
                    <td className="r"><span className={`dc-dir ${DIR_CLS[f.now.dir]}`}>{f.now.dir}</span></td>
                    <td className="r"><span className={`dc-state s-${f.now.state.replace(/ /g, '-').toLowerCase()}`}>{f.now.state}</span></td>
                    {play && <td className="r"><span className={`dc-push ${PUSH[play.push[f.key]][1]}`}>{pushLabel(play.push[f.key], f.now.dir)}</span></td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {history.length > 1 && (
        <div className="card card-pad dc-hist">
          <b>Regime, week by week</b>
          <div className="dc-hist-row">
            {history.map((h) => <span key={h.date} className={`dc-hist-cell tone-${h.regime.tone}`} title={`${fmtDay(h.date)}: ${h.regime.name} (${h.aligned} forces)`}><i />{h.regime.name.split(' ')[0]}<small>{fmtDay(h.date).replace(/, \d+$/, '')}</small></span>)}
          </div>
        </div>
      )}
    </>
  );
}

function ConfirmTab({ series, regime, asset, play }) {
  const c = play ? confirmAssetRead(series, asset, play.bias) : confirmRead(series, regime.bias);
  const want = play ? (c.want === 'on' ? 'bullish' : 'bearish') : c.want === 'off' ? 'bearish' : 'bullish';
  return (
    <div className="card dc-table-card">
      <div className="dc-card-head">
        <div><b>The confirmation markets</b><p className="muted">{play ? (play.bias === 'neutral' ? <>The forces don’t pick a side for {MARKETS[asset].name} — which way do the markets around it lean? (Counted: {want})</> : <>Do the markets around {MARKETS[asset].name} agree with the {want} read?</>) : <>Do the markets agree with the {regime.bias === 'neutral' ? `leaning (${want})` : `${want} overall read (${regime.name})`}?</>}</p></div>
        <div className="dc-agree">
          <span className="dc-dashes">{c.rows.map((r) => <i key={r.id} className={r.ok === true ? 'ok' : r.ok === false ? 'no' : ''} />)}</span>
          <b>{c.agree}</b><span className="muted">/{c.total}</span>
        </div>
      </div>
      <div className="tbl-wrap">
        <table className="tbl dc-tbl">
          <thead><tr><th style={{ width: 40 }}>OK</th><th>Market</th><th className="r">Today</th><th className="r">1M change</th><th className="r">Sign</th></tr></thead>
          <tbody>
            {c.rows.map((r) => {
              const def = seriesDef(r.id);
              return (
                <tr key={r.id}>
                  <td>{r.ok === true ? <Check size={15} className="pos" /> : r.ok === false ? <X size={15} className="neg" /> : <Minus size={15} className="muted" />}</td>
                  <td><span className="row gap6">{r.label}<span className="dc-tip" title={r.tip}><Info size={13} /></span></span></td>
                  <td className="r"><b>{r.s ? fmtValue(def, r.s.v) : '—'}</b></td>
                  <td className="r muted">{r.s ? fmtChange(def, r.s.chg) : '—'}</td>
                  <td className="r">{r.sign && <span className={`dc-sign ${r.sign}`}>{r.sign === 'neutral' ? 'NEUTRAL' : play ? (r.sign === 'on' ? 'BULLISH' : 'BEARISH') : r.sign === 'off' ? 'RISK OFF' : 'RISK ON'}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Monday–Friday of the current week in your home time zone */
function weekDays(now) {
  const today = wallClock(new Date(now)).slice(0, 10);
  const d = new Date(`${today}T12:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Mon = 0
  const mon = new Date(d.getTime() - dow * 86400000);
  return { today, days: Array.from({ length: 5 }, (_, i) => isoDay(mon.getTime() + i * 86400000)) };
}

function TriggerTab({ asset }) {
  const { state, setSetting } = useStore();
  const allCcy = state.settings.dcAllCcy === true;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const { today, days } = weekDays(now);
  const { data, loading, error } = useMacro(`/api/macro/calendar?from=${days[0]}&to=${days[4]}${state.settings.ecTradingView === false ? '&tv=0' : ''}`, { poll: 5 * 60e3 });
  const events = (data?.events || []).filter((e) => !e.allDay && (e.impact === 'high' || e.impact === 'medium') && (allCcy || e.ccy === 'USD'));
  const byDay = Object.fromEntries(days.map((d) => [d, []]));
  for (const e of events) { const d = wallClock(e.t)?.slice(0, 10); if (byDay[d]) byDay[d].push(e); }
  const next = events.filter((e) => Date.parse(e.t) > now).sort((a, b) => a.t.localeCompare(b.t))[0];
  const hc = next && hotCold(next.title);
  const mk = asset !== 'general' ? MARKETS[asset] : null;
  const fx = (title, sign) => { if (!mk) return null; const e = hotEffect(title, asset) * sign; return e ? <span className={`dc-fx ${e > 0 ? 'pos' : 'neg'}`}>{mk.label} {e > 0 ? '▲' : '▼'}</span> : <span className="dc-fx muted">{mk.label} —</span>; };
  const wd = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }).toUpperCase();
  return (
    <div className="card dc-table-card">
      <div className="dc-card-head">
        <div><b>This week’s calendar</b><p className="muted">What can move prices, and which way would it push the read?</p></div>
        <Seg value={allCcy ? 'all' : 'usd'} onChange={(v) => setSetting('dcAllCcy', v === 'all')} options={[{ value: 'usd', label: 'USD' }, { value: 'all', label: 'All currencies' }]} />
      </div>
      {error && !data && <div className="ec-warn" style={{ margin: '0 16px 12px' }}><TriangleAlert size={15} /> {error}</div>}
      {next ? (
        <div className={`dc-next imp-${next.impact}`}>
          <div className="dc-next-cd"><small>Next up</small><b>{countdown(Date.parse(next.t) - now)}</b></div>
          <div className="dc-next-body">
            <div className="row gap8 wrap"><b className="dc-next-title">{allCcy && <span>{FLAGS[next.ccy] || ''} </span>}{next.title}</b><span className="muted no-i18n">{wd(wallClock(next.t).slice(0, 10))} {fmtTime12(wallClock(next.t))}</span><span className={`dc-imp ${next.impact}`}>{next.impact === 'high' ? 'HIGH' : 'MED.'} IMPACT</span></div>
            <div className="dc-hc">
              <span><b className="hot">HOTTER</b> → {hc.hot}{fx(next.title, 1)}</span>
              <span><b className="cold">COOLER</b> → {hc.cold}{fx(next.title, -1)}</span>
              {(next.forecast || next.previous) && <span className="muted">forecast {next.forecast || '—'} · previous {next.previous || '—'}</span>}
            </div>
          </div>
        </div>
      ) : <div className="ec-empty" style={{ margin: '0 16px 12px' }}>{loading ? 'Loading this week’s calendar…' : 'Nothing high or medium impact left this week.'}</div>}
      <div className="dc-week">
        {days.map((d) => (
          <div key={d} className={`dc-day ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`}>
            <div className="dc-day-h">{wd(d)}{d === today && <small>TODAY</small>}</div>
            {byDay[d].length ? byDay[d].map((e) => (
              <a key={e.id} href="#/macro/calendar" className={`dc-ev imp-${e.impact} ${Date.parse(e.t) < now ? 'done' : ''}`} title={hotCold(e.title).hot}>
                <b>{allCcy && `${FLAGS[e.ccy] || ''} `}{e.title}</b>
                <span className="muted">{fmtTime12(wallClock(e.t))}{e.actual ? ` · ${e.actual}` : ''}</span>
                <small>{e.impact === 'high' ? 'HIGH IMPACT' : 'MED. IMPACT'}{mk && hotEffect(e.title, asset) !== 0 && <i className="dc-ev-fx">hotter = {mk.label} {hotEffect(e.title, asset) > 0 ? '▲' : '▼'}</i>}</small>
              </a>
            )) : <span className="dc-none muted">—</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Look at an earlier day, keep today's read with a note, and reopen the ones kept. */
function LookBack({ read, day, onDay, exact, snap }) {
  const { state, setSetting } = useStore();
  const [note, setNote] = useState(null);
  const [list, setList] = useState(false);
  const snaps = state.settings.macroSnaps || [];
  const save = () => { setSetting('macroSnaps', (c) => [...(c || []), snapshotOf(read, note)].slice(-300)); setNote(null); };
  const drift = snap ? snapshotDrift(snap, read) : [];
  const show = (id, x) => (x ? `${fmtValue(seriesDef(id), x.v)} (${x.dir.toLowerCase()}, ${fmtDay(x.date)})` : 'nothing');
  return (
    <div className="card card-pad dc-back">
      <div className="row gap8 wrap">
        <label className="row gap6"><span className="muted">Read as of</span><input className="input" type="date" value={day || ''} max={wallClock(new Date()).slice(0, 10)} onChange={(e) => onDay(e.target.value || null)} /></label>
        {day && <button className="btn sm" onClick={() => onDay(null)}>Back to today</button>}
        <span className="grow" />
        {snaps.length > 0 && <button className="btn sm" onClick={() => setList((x) => !x)}>Saved reads ({snaps.length})</button>}
        {!day && !IS_VIEWER && note == null && <button className="btn sm" onClick={() => setNote('')}>Save today’s read</button>}
      </div>
      {note != null && <div className="col gap8" style={{ marginTop: 10 }}><textarea className="textarea" autoFocus style={{ minHeight: 64 }} placeholder="What do you expect, and what would change your mind? (optional)" value={note} onChange={(e) => setNote(e.target.value)} /><div className="row gap6"><button className="btn sm primary" onClick={save}>Save</button><button className="btn sm" onClick={() => setNote(null)}>Cancel</button></div></div>}
      {list && <div style={{ marginTop: 8 }}>{[...snaps].reverse().map((x) => <div key={x.id} className="rec-line"><button className="btn xs" onClick={() => onDay(wallClock(x.at).slice(0, 10), x.id)}>Open</button><span className="muted">{fmtDay(wallClock(x.at).slice(0, 10))}</span><b>{x.name}</b><span className="muted">{x.aligned}/{x.of}</span><span className="grow truncate" title={x.note}>{x.note}</span>{!IS_VIEWER && <button className="icon-btn" title="Delete this saved read" onClick={() => setSetting('macroSnaps', (c) => (c || []).filter((y) => y.id !== x.id))}><X size={13} /></button>}</div>)}</div>}
      {day && <p className="muted" style={{ margin: '10px 0 0', fontSize: 13 }}>Only figures that were out by the end of {fmtDay(day)}. {exact ? 'Values are the ones this journal had saved then.' : 'This journal wasn’t keeping originals yet on that day, so release dates are each source’s usual delay and later corrections can’t be undone.'}</p>}
      {snap && <div className="dc-snap"><b>Saved {fmtDay(wallClock(snap.at).slice(0, 10))}, {fmtTime12(wallClock(snap.at))}: {snap.name}, {snap.aligned} of {snap.of} forces</b>{snap.note && <p>{snap.note}</p>}
        {drift.length ? <div className="muted">Different when rebuilt now: {drift.map((d) => `${d.label} was ${show(d.id, d.from)}, now ${show(d.id, d.to)}`).join('; ')}.</div> : <div className="muted">Rebuilt now, every figure is the same.</div>}</div>}
    </div>
  );
}

export default function DailyCheck() {
  const { state, setSetting } = useStore();
  const { series: live, got, loading, error, refreshing, reload } = useSeries(ALL, FROM, { history: true });
  const [day, setDay] = useState(null); // an earlier day to read the page as of
  const [snapId, setSnapId] = useState(null);
  const snap = snapId && (state.settings.macroSnaps || []).find((x) => x.id === snapId);
  const pickDay = (d, id = null) => { setDay(d); setSnapId(id); };
  const moment = snap ? Date.parse(snap.at) : day ? homeInstant(`${day}T23:59`) : null;
  const series = useMemo(() => (moment ? seriesAt(ALL, got, moment) : live), [moment, got, live]);
  const end = moment || Date.now();
  const read = useMemo(() => readRegime(series, seriesAt(FORCE_IDS, got, end - 7 * 86400000)), [series, got]); // eslint-disable-line react-hooks/exhaustive-deps
  const history = useMemo(() => regimeHistory(series, 12, (d) => seriesAt(FORCE_IDS, got, Math.min(end, Date.parse(`${d}T23:59:59Z`)))), [series, got]); // eslint-disable-line react-hooks/exhaustive-deps
  const exact = moment ? rawIds(FORCE_IDS).every((id) => keptSince(got[id]?.v, moment)) : true;
  const asset = MARKETS[state.settings.dcAsset] ? state.settings.dcAsset : 'general';
  const setAsset = (v) => setSetting('dcAsset', v);
  const [tab, setTab] = useState('regime');
  if (!read) {
    return (
      <div className="page dc-page">
        <h1 className="page-title macro-title">Daily Check</h1>
        {error && <div className="ec-warn"><TriangleAlert size={15} /> {error}</div>}
        {day && <button className="btn sm" style={{ marginBottom: 12 }} onClick={() => pickDay(null)}>Back to today</button>}
        <div className="ec-empty">{loading || refreshing ? 'Reading the five forces from FRED… (the first time takes a few seconds)' : day ? 'Not enough figures had been released by then to read the regime.' : 'At least three of the five forces need a figure. Try again in a minute.'}</div>
      </div>
    );
  }
  const g = read.today.regime;
  const last = read.lastWeek.regime;
  const mk = MARKETS[asset];
  const play = mk ? assetPlaybook(asset, read.today.dirs) : null;
  const playLast = mk ? assetPlaybook(asset, read.lastWeek.dirs) : null;
  const tone = play ? BIAS_TONE[play.bias] : g.tone;
  // General: each force's place in its 1-year range · a market: how hard each force pushes that market (middle ring = no effect)
  const pos = (k) => AXES.map((a) => { const f = read.forces.find((x) => x.key === a); return !f[k] ? (play ? 0.5 : 0) : play ? pushStrength(asset, a, f[k]) : f[k].pos; });
  const book = play ? play : { ifs: conditions(g, read.today.dirs), then: g.then, ends: g.ends };
  return (
    <div className={`page dc-page tone-${tone}`}>
      <LookBack read={read} day={day} onDay={pickDay} exact={exact} snap={snap} />
      <div className="dc-hero">
        <div className="dc-hero-l">
          <span className="dc-eyebrow">{play ? `${mk.label} · ${day ? fmtDay(day) : 'today’s read'}` : day ? `Regime on ${fmtDay(day)}` : 'Today’s regime'}</span>
          {play ? (
            <>
              <h1 className="dc-name dc-bias-name">{biasLabel(play)}</h1>
              <p className="dc-sum">The five forces net out <b>{play.score > 0 ? '+' : ''}{play.score}</b> for {mk.name}: {play.support} pushing {play.bias === 'bearish' ? 'against it' : 'for it'}, {play.against} the other way. <span className="muted">In a {g.name.toLowerCase()} regime: {g.reads[asset][1]}</span></p>
            </>
          ) : (
            <>
              <h1 className="dc-name">{g.name}</h1>
              <p className="dc-sum">{g.summary}</p>
            </>
          )}
          <div className="row gap8 wrap">
            {play
              ? play.bias === 'neutral'
                ? <span className="dc-aligned" title={`Forces pushing ${mk.name} up / down`}>For / against {mk.name}:&nbsp;<b>{Object.values(play.push).filter((v) => v > 0).length}</b>&nbsp;/&nbsp;<b>{Object.values(play.push).filter((v) => v < 0).length}</b></span>
                : <span className="dc-aligned" title={`How many of the five forces push ${mk.name} the way of today’s read`}>Forces {play.bias === 'bearish' ? 'against' : 'behind'} {mk.name}:&nbsp;<b>{play.support}</b>/5</span>
              : <span className="dc-aligned" title="How many of the five forces are doing what this regime usually looks like">Forces aligned:&nbsp;<b>{read.today.aligned}</b>/{read.of}</span>}
            {play ? (playLast.bias !== play.bias && <span className="dc-was muted">Last week: {biasLabel(playLast)}</span>) : last.id !== g.id && <span className="dc-was muted">Last week: {last.name}</span>}
            {play && <span className={`dc-regime-tag tone-${g.tone}`}>{g.name}</span>}
          </div>
        </div>
        <div className="dc-hero-c">
          <span className="dc-eyebrow center">Read the page for</span>
          <Seg value={asset} onChange={setAsset} options={ASSETS} />
          <Radar now={pos('now')} then={pos('then')} tone={tone} dots={play ? AXES.map((a) => PUSH[play.push[a]][1]) : null} mid={!!play} />
          <div className="dc-radar-key">
            <span><i className="now" />Today</span><span><i className="then" />Last week</span>
            {play && <><span><i className="pd pos" />Helps</span><span><i className="pd neg" />Hurts</span><span><i className="midk" />No effect</span></>}
          </div>
        </div>
        <div className="dc-hero-r">
          <span className="dc-eyebrow center">{play ? `What each force does to ${mk.name}` : 'Regime details'}</span>
          {read.forces.map((f) => (
            !f.now ? <div key={f.key} className="dc-detail"><i className="flat" /><span>{f.label}</span><b className="warn">no figure</b></div> : play ? (
              <div key={f.key} className="dc-detail" title={`${f.label} ${f.now.dir.toLowerCase()} — ${pushLabel(play.push[f.key], f.now.dir)} for ${mk.name}`}>
                <i className={PUSH[play.push[f.key]][1] === 'flat' ? 'flat' : PUSH[play.push[f.key]][1] === 'pos' ? 'up' : 'down'} /><span>{f.label} <small className="muted">{f.now.dir.toLowerCase()}</small></span>
                <b className={`dc-push ${PUSH[play.push[f.key]][1]}`}>{pushLabel(play.push[f.key], f.now.dir)}</b>
              </div>
            ) : (
              <div key={f.key} className="dc-detail"><i className={DIR_CLS[f.now.dir]} /><span>{f.label}</span><b className={`dc-dir ${DIR_CLS[f.now.dir]}`}>{f.now.dir}</b></div>
            )
          ))}
          {read.missing.length > 0 && <span className="warn" style={{ fontSize: 12.5 }}>Read from {read.of} of 5 forces.</span>}
          <span className="muted dc-asof">Data to {fmtDay(read.asOf)} <button className="icon-btn" onClick={reload} title="Reload"><RefreshCw size={13} className={refreshing ? 'spin' : ''} /></button></span>
        </div>
      </div>

      <div className="dc-sec-head"><b>Playbook{play ? ` · ${mk.label}` : ''}</b><p className="muted">{play ? `What this backdrop usually asks for in ${mk.name}.` : 'What does this environment usually ask for?'}</p></div>
      <Playbook {...book} />

      <div className="dc-tabs">
        {[['regime', 'Regime'], ['confirm', 'Confirmation'], ['trigger', 'Trigger']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'regime' && <ForcesTab read={read} history={history} asset={asset} play={play} series={series} now={end} />}
      {tab === 'confirm' && <ConfirmTab series={series} regime={g} asset={asset} play={play} />}
      {tab === 'trigger' && (day ? <div className="ec-empty">This tab shows the current week. Go back to today, or see that week in the <a href="#/macro/calendar">Economic Calendar</a>.</div> : <TriggerTab asset={asset} />)}

      <details className="dc-how card card-pad">
        <summary>How the regime is read</summary>
        <p>Each force’s direction compares today with about a month ago (monthly data: with the average of the three prints before), measured against its own 1-year range — a move of more than a tenth of that range counts as up or down. The regime is the pattern the directions fit best: {[...REGIMES, MIXED].map((r) => r.name).join(', ')}. “Forces aligned” counts how many of the five forces match that pattern. Last week and the weekly history use only figures that were already out at the time.</p>
        <p>For a market, each force that is moving counts +1 if it usually helps that market and −1 if it hurts it: stocks like growth and liquidity and dislike inflation, tightening and stress; gold likes inflation, liquidity and stress and dislikes tightening; the dollar likes growth, inflation, tightening and stress; oil likes growth, inflation and liquidity. +2 or more reads bullish, −2 or less bearish.</p>
        <p className="muted">Sources: FRED® — Chicago Fed National Activity Index, producer prices, the Fed’s balance sheet, reverse repo and Treasury account, the Fed funds target and ICE BofA high-yield spreads. A rules-based read of public data, not financial advice.</p>
      </details>
    </div>
  );
}
