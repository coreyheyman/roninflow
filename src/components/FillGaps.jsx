// Fills that don't add up to whole trades because an opening is missing: says where, and lets you put it right.
import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store/store';
import { useConnect } from './ConnectSync';
import { Private, useToast } from './ui';
import { platformName } from '../lib/connectors';
import { fmtDateTime, fmtPx, wallClock } from '../lib/stats';

const side = (q) => (q > 0 ? 'long' : 'short');
const n = (q) => +Math.abs(q).toFixed(8);
/** What was open before the fills, for a gap: the other side of what is left over, or of what was closed. */
export const openedBefore = (g) => (g.kind === 'cut' ? -g.side * g.qty : -g.qty);
/** Wall-clock time in your time zone → an exact instant. */
export function instant(local) {
  const d = new Date(local);
  if (Number.isNaN(+d)) return null;
  return new Date(+d + (d - new Date(wallClock(d)))).toISOString();
}

export function GapText({ g, when = (t) => t }) {
  if (g.kind === 'cut') return <>{g.side > 0 ? 'Bought' : 'Sold'} {n(g.qty)} at {fmtPx(g.price)} on {fmtDateTime(when(g.first))} to close a {side(-g.side)} position. Its opening isn’t here, so this trade isn’t in your results.</>;
  return <>These fills leave you {n(g.qty)} {side(g.qty)} since {fmtDateTime(when(g.since))}.{g.broker !== undefined ? ` Your broker shows ${g.broker ? `${n(g.broker)} ${side(g.broker)}` : 'no position'}, so a fill is missing.` : ''}{g.likely ? ` It looks like you were already ${n(g.qty)} ${side(-g.qty)} before the first fill. If so, the trades after it are paired the wrong way round.` : ''}</>;
}

/** Opening price and time. The price is optional where leaving that one trade out still puts the rest right. */
export function OpeningForm({ g, needPrice, onSave, busy }) {
  const [price, setPrice] = useState(''), [time, setTime] = useState('');
  const ok = Number(price) > 0;
  return (
    <form className="row gap8 wrap" onSubmit={(e) => { e.preventDefault(); if (ok || !needPrice) onSave({ price: ok ? Number(price) : undefined, time: ok && time ? time : undefined }); }}>
      <input className="input" style={{ height: 32, width: 160 }} type="number" step="any" min="0" aria-label="Opening price" placeholder="Opening price" value={price} onChange={(e) => setPrice(e.target.value)} />
      <input className="input" style={{ height: 32, width: 200 }} type="datetime-local" aria-label="Opening time" disabled={!ok} value={time} onChange={(e) => setTime(e.target.value)} />
      <button className="btn xs" type="submit" disabled={busy || (needPrice && !ok)}>{ok ? `Add the ${side(openedBefore(g))} opening` : needPrice ? 'Add the opening' : `I was already ${side(openedBefore(g))}`}</button>
    </form>
  );
}

export default function FillGaps() {
  const { state } = useStore();
  const { checkNow } = useConnect();
  const toast = useToast();
  const [gaps, setGaps] = useState([]), [busy, setBusy] = useState(false), [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try { const r = await fetch('/api/connect/gaps', { cache: 'no-store' }); if (r.ok) setGaps((await r.json()).gaps || []); } catch { /* offline, or a view-only copy */ }
  }, []);
  const seen = state.settings.connect?.cursor;
  useEffect(() => { load(); }, [load, seen]);
  const acct = state.settings.account;
  const folded = state.settings.connect?.folded || []; // copies already merged into the real account
  const mine = gaps.filter((g) => !folded.includes(g.account) && (acct === 'all' || g.account === acct)), todo = mine.filter((g) => g.kind !== 'set'), done = mine.filter((g) => g.kind === 'set');
  if (!mine.length) return null;
  const send = async (g, body, said) => {
    setBusy(true);
    try {
      const r = await fetch('/api/connect/gaps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: g.source, account: g.account, contract: g.contract, kind: g.kind, first: g.first, ...body }) });
      const j = await r.json();
      if (r.ok) { setGaps(j.gaps || []); toast(said); checkNow(); } else { toast(j.error || 'That did not save.'); load(); }
    } catch { toast('That did not save. Try again.'); }
    setBusy(false);
  };
  return (
    <div className="panel" style={{ marginBottom: 16, padding: '12px 20px' }}>
      <button className="row gap8" style={{ width: '100%', textAlign: 'left' }} aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow">{todo.length ? `${todo.length} market${todo.length === 1 ? ' has fills' : 's have fills'} with a missing opening` : done.some((g) => g.list.some((o) => o.flat)) ? `Missing fills worked around: ${done.length}` : `Openings you added: ${done.length}`}</span>
        <span className="muted" style={{ fontSize: 13 }}>{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && todo.map((g) => (
        <div key={`${g.source}|${g.account}|${g.contract}|${g.kind}|${g.first}`} className="col gap8" style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12, fontSize: 13.5 }}>
          <div><b style={{ fontWeight: 600 }}>{g.contract}</b> <span className="muted"><Private>{g.account}</Private> · {platformName(g.source)}</span></div>
          <div className="muted"><GapText g={g} when={wallClock} /></div>
          <div className="row gap8 wrap">
            <OpeningForm g={g} needPrice={g.kind === 'cut'} busy={busy} onSave={(v) => send(g, { price: v.price, time: v.time ? instant(v.time) : undefined }, v.price ? 'Opening added' : 'Trades paired again')} />
            <button className="btn xs" disabled={busy} onClick={() => send(g, { fine: true }, 'Left as it is')}>{g.kind === 'cut' ? 'Leave it out' : 'It’s right as it is'}</button>
          </div>
        </div>
      ))}
      {open && done.map((g) => g.list.every((o) => o.flat) ? (
        <div key={`${g.source}|${g.account}|${g.contract}|set`} className="row gap8 wrap" style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12, fontSize: 13.5 }}>
          <span className="grow"><b style={{ fontWeight: 600 }}>{g.contract}</b> <span className="muted"><Private>{g.account}</Private> · A fill before {g.list.map((o) => wallClock(o.time).slice(0, 16).replace('T', ' ')).join(' and ')} never arrived. Your broker showed nothing held, so the trade it belonged to is left out.</span></span>
          <button className="btn xs" disabled={busy} onClick={() => send(g, { clear: true }, 'Back to the fills alone')}>Undo</button>
        </div>
      ) : (
        <div key={`${g.source}|${g.account}|${g.contract}|set`} className="row gap8 wrap" style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12, fontSize: 13.5 }}>
          <span className="grow"><b style={{ fontWeight: 600 }}>{g.contract}</b> <span className="muted"><Private>{g.account}</Private> · {g.list.some((o) => o.auto) ? 'Your broker showed you already held' : 'You said it opened'} {g.list.map((o) => `${n(o.qty)} ${side(o.qty)}${o.price ? ` at ${fmtPx(o.price)}` : ''}`).join(', ')}</span></span>
          <button className="btn xs" disabled={busy} onClick={() => send(g, { clear: true }, 'Back to the fills alone')}>Undo</button>
        </div>
      ))}
      {open && <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>Changing this pairs the market’s fills again. Trades you have written notes on, tagged or reviewed are kept, so delete any that are no longer right.</div>}
    </div>
  );
}
