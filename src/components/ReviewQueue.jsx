// One trade at a time, sized for a phone: what happened, a strategy, what pulled you off plan, a rating and a line of notes.
import { useState } from 'react';
import { Check, ChevronLeft, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Money, Stars } from './ui';
import { BlockerPicker } from './Playbook';
import { TradeDrawer } from './TradeForms';
import { fmtDate, fmtTime12, fmtHold, holdSeconds } from '../lib/stats';
import { queueStep } from '../lib/reviewQueue';

export default function ReviewQueue({ trades, onClose }) {
  const { state, updateTrade } = useStore();
  const [ids] = useState(() => trades.map((t) => t.id)); // the list stays as it was when opened, so nothing jumps
  const [at, setAt] = useState(ids[0]);
  const [full, setFull] = useState(false);
  const byId = new Map(state.trades.map((t) => [t.id, t]));
  const t = byId.get(at), q = queueStep(ids, byId, at);
  const go = (id) => { setAt(id); document.querySelector('.rq-body')?.scrollTo(0, 0); };
  const up = (patch) => updateTrade(t.id, patch);
  return (
    <div className="rq" role="dialog" aria-modal="true" aria-label="Review trades one by one">
      <div className="rq-head">
        <button className="icon-btn" aria-label="Previous trade" disabled={!q.prev} onClick={() => go(q.prev)}><ChevronLeft size={20} /></button>
        <div className="grow" style={{ textAlign: 'center' }}>{q.left ? `${q.left} left to review` : 'All reviewed'}</div>
        <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={20} /></button>
      </div>
      {!t ? <div className="rq-body"><div className="empty">{q.left ? 'Those are all for now. The ones you left are still in the inbox.' : 'Nothing left to review.'}</div></div> : (
        <div className="rq-body">
          <div className="rq-top"><div><b>{t.symbol}</b> <span className={`dir ${t.direction}`}>{t.direction}</span></div><b className="rq-pnl"><Money v={t.pnl} colored /></b></div>
          <div className="muted">{fmtDate(t.entry)}, {fmtTime12(t.entry)} · held {fmtHold(holdSeconds(t))} · {t.qty} at {t.entryPrice} to {t.exitPrice}</div>
          <div className="field"><label className="label">Strategy</label>
            <select className="select" value={t.strategyId || ''} onChange={(e) => up({ strategyId: e.target.value || null })}><option value="">No strategy</option>{state.strategies.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div className="field"><label className="label">What pulled you off your plan?</label><BlockerPicker value={t.blockers || []} onChange={(blockers) => up({ blockers })} /></div>
          <div className="field"><label className="label">Execution rating</label><Stars value={t.rating || 0} onChange={(rating) => up({ rating })} /></div>
          <div className="field"><label className="label">Notes</label><textarea className="textarea" value={t.notes || ''} onChange={(e) => up({ notes: e.target.value })} placeholder="What was the setup? Did you follow your plan?" /></div>
          <button className="btn" onClick={() => setFull(true)}>Open the whole trade</button>
        </div>
      )}
      <div className="rq-foot">
        {t ? <>
          <button className="btn" onClick={() => go(q.next)}>Later</button>
          <button className="btn primary grow" onClick={() => { up({ reviewed: true }); go(q.next); }}><Check size={16} /> {t.reviewed ? 'Next' : 'Reviewed'}</button>
        </> : <button className="btn primary grow" onClick={onClose}>Done</button>}
      </div>
      {full && t && <TradeDrawer trade={t} onClose={() => setFull(false)} />}
    </div>
  );
}
