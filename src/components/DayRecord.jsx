// Extra parts of a diary day: setups you saw and skipped, positions held over the day, and when the day was written.
import { useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, Trash } from 'lucide-react';
import { useStore, useAccountTrades } from '../store/store';
import { Money } from './ui';
import Gallery from './Gallery';
import { fmtDate, fmtDateTime, fmtTime12, uid, wallClock } from '../lib/stats';
import { heldOver } from '../lib/tradeRecord';
import { SKIP_REASONS } from '../lib/playbookRecord';
import { checkedInFirst } from '../lib/diaryRecord';
import { IS_VIEWER } from '../lib/shareMode';

const stamp = (iso) => fmtDateTime(wallClock(iso));
export function WrittenNote({ entry, part }) {
  const w = entry.written?.[part];
  if (!w || IS_VIEWER) return null;
  const orig = typeof w.orig === 'string' ? w.orig : null;
  return <div className="muted" style={{ fontSize: 12, marginTop: 8 }}>{w.first ? `Written ${stamp(w.first)}` : 'Written earlier'}{w.orig !== undefined ? `, changed later on ${stamp(w.last)}` : ''}.
    {orig && <details className="rec-orig"><summary>What it said first</summary><div className="rte" style={{ padding: 0, minHeight: 0 }} dangerouslySetInnerHTML={{ __html: orig }} /></details>}</div>;
}
export function CheckInTiming({ entry, day }) {
  const first = day ? checkedInFirst(entry, day.trades.map((t) => t.entry).sort()[0]) : null, was = entry.written?.pre?.orig;
  if (IS_VIEWER || (first !== false && !was)) return null;
  return <div className="muted" style={{ fontSize: 12.5 }}>{first === false && <span className="warn">Filled in after the first trade, so mood, sleep and focus may be colored by how it went. </span>}
    {was && <>Changed on a later day{was.mood || was.goal || was.maxLoss ? `. At first: ${[was.mood && `mood ${was.mood} of 5`, was.goal && `goal “${was.goal}”`, was.maxLoss && `max loss ${was.maxLoss}`].filter(Boolean).join(', ')}` : ''}.</>}</div>;
}

/** Trades open over this day that didn't both start and end on it. */
export function HeldPanel({ date, entry, onOpen }) {
  const { saveDiary } = useStore();
  const all = useAccountTrades();
  const list = useMemo(() => heldOver(all, date), [all, date]);
  if (!list.length) return null;
  return (
    <div className="panel" style={{ marginBottom: 22 }}>
      <div className="card-title" style={{ marginBottom: 10 }}>Held overnight</div>
      {list.map((t) => { const opened = String(t.entry).slice(0, 10), closed = String(t.exit).slice(0, 10); return (
        <div key={t.id} className="held-row">
          <button className="row gap8" onClick={() => onOpen(t)}><b>{t.symbol}</b><span className={`dir ${t.direction}`}>{t.direction}</span><span className="muted">{opened === date ? `opened today, held until ${fmtDate(closed)}` : closed === date ? `opened ${fmtDate(opened)}, closed today` : `opened ${fmtDate(opened)}, still open this day`}</span>{closed === date && <Money v={t.pnl} colored />}</button>
          {(t.thesis || t.notes) && <p className="muted">Opening note: {String(t.thesis || t.notes).slice(0, 400)}</p>}
          <textarea className="textarea" style={{ minHeight: 48 }} readOnly={IS_VIEWER} placeholder="How did you manage it this day?" value={entry.held?.[t.id] || ''} onChange={(e) => saveDiary(date, { held: { ...(entry.held || {}), [t.id]: e.target.value } })} />
        </div>
      ); })}
    </div>
  );
}

/** Valid setups you didn't take. */
export function MissedPanel({ date, entry }) {
  const { state, saveDiary } = useStore();
  const list = entry.missed || [];
  const blank = { time: '', strategyId: '', symbol: '', direction: 'Long', why: SKIP_REASONS[0], note: '' };
  const [f, setF] = useState(null);
  const [pics, setPics] = useState(null); // the setup whose pictures are open
  const latest = useRef(list);
  latest.current = list;
  const setImages = (id, images) => { latest.current = latest.current.map((x) => (x.id === id ? { ...x, images } : x)); saveDiary(date, { missed: latest.current }); };
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const add = () => { const id = uid('m'); saveDiary(date, { missed: [...list, { id, at: new Date().toISOString(), ...f, symbol: f.symbol.trim().toUpperCase() }] }); setF(null); setPics(id); };
  if (IS_VIEWER && !list.length) return null;
  return (
    <div className="panel" style={{ marginBottom: 22 }}>
      <div className="panel-head wrap"><div className="card-title">Setups you skipped</div>{!f && !IS_VIEWER && <button className="btn xs" onClick={() => setF(blank)}><Plus size={13} /> Add one</button>}</div>
      {!list.length && !f && <div className="muted" style={{ fontSize: 13 }}>A valid setup you saw and didn’t take is worth writing down: it shows what hesitation or a rule costs.</div>}
      {list.map((m) => <div key={m.id}><div className="rec-line"><span className="muted">{m.time ? fmtTime12(`${date}T${m.time}:00`) : ''}</span><b>{m.symbol || '—'} {m.direction}</b><span className="grow">{state.strategies.find((s) => s.id === m.strategyId)?.name || 'No strategy'} · {m.why}{m.note ? `. ${m.note}` : ''}</span>{(!IS_VIEWER || m.images?.length > 0) && <button className="btn xs" aria-expanded={pics === m.id} onClick={() => setPics(pics === m.id ? null : m.id)}><ImagePlus size={13} /> {m.images?.length ? `${m.images.length} picture${m.images.length === 1 ? '' : 's'}` : 'Add picture'}</button>}{!IS_VIEWER && <button className="icon-btn" title="Remove" onClick={() => saveDiary(date, { missed: list.filter((x) => x.id !== m.id) })}><Trash size={13} /></button>}</div>
        {pics === m.id && <Gallery images={m.images || []} onChange={(images) => setImages(m.id, images)} />}</div>)}
      {f && <div className="form-grid" style={{ marginTop: 10 }}>
        <div className="field"><label className="label">Time</label><input className="input" type="time" value={f.time} onChange={set('time')} /></div>
        <div className="field"><label className="label">Market</label><input className="input" value={f.symbol} onChange={set('symbol')} placeholder="MNQ, AAPL…" /></div>
        <div className="field"><label className="label">Strategy</label><select className="select" value={f.strategyId} onChange={set('strategyId')}><option value="">No strategy</option>{state.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div className="field"><label className="label">Side</label><select className="select" value={f.direction} onChange={set('direction')}><option>Long</option><option>Short</option></select></div>
        <div className="field"><label className="label">Why not</label><select className="select" value={f.why} onChange={set('why')}>{SKIP_REASONS.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field"><label className="label">What it did next</label><input className="input" value={f.note} onChange={set('note')} placeholder="Ran 40 points, stopped out first…" /></div>
        <div className="full row gap8"><button className="btn white sm" disabled={!f.symbol.trim()} onClick={add}>Save</button><button className="btn sm" onClick={() => setF(null)}>Cancel</button></div>
      </div>}
    </div>
  );
}
