import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Target, TriangleAlert, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Money } from './ui';
import { TradeDrawer } from './TradeForms';
import { findings, drillProgress } from '../lib/evidence';
import { fmtDate, fmtTime12, fmtMoney, todayKey } from '../lib/stats';

const pct = (v) => `${Math.round(v * 100)}%`;

/** The trades behind a claim. Any of them opens. */
function Trades({ ids, all, onOpen }) {
  const list = useMemo(() => { const s = new Set(ids); return all.filter((t) => s.has(t.id)).sort((a, b) => b.entry.localeCompare(a.entry)); }, [ids, all]);
  return (
    <div className="col" style={{ maxHeight: 220, overflow: 'auto', marginTop: 8, borderTop: '1px solid var(--border)' }}>
      {list.slice(0, 200).map((t) => (
        <button key={t.id} className="row gap12" style={{ padding: '6px 2px', fontSize: 13, borderBottom: '1px solid var(--border)', textAlign: 'left' }} onClick={() => onOpen(t)}>
          <span className="muted" style={{ width: 170 }}>{fmtDate(t.entry)} · {fmtTime12(t.entry)}</span><span className="grow">{t.direction} {t.qty} {t.symbol}</span><Money v={t.pnl} colored />
        </button>
      ))}
      {list.length > 200 && <span className="muted" style={{ fontSize: 12, padding: 6 }}>Latest 200 of {list.length} shown.</span>}
    </div>
  );
}

function Finding({ f, all, onOpen, drill, onDrill }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ padding: '14px 0', borderTop: '1px solid var(--border)' }}>
      <div className="row gap12" style={{ alignItems: 'baseline' }}>
        <b className="grow" style={{ fontWeight: 500 }}>{f.title}</b>
        <span className="badge neutral">{f.sure === 'clear' ? 'Clear pattern' : 'Early sign'}</span>
        <Money v={f.total} colored />
      </div>
      <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.55 }}>
        {f.n} decisions, {fmtMoney(f.avg, { sign: true })} each and {pct(f.winRate)} won. {f.other[0].toUpperCase() + f.other.slice(1)}: {f.otherN} decisions, {fmtMoney(f.otherAvg, { sign: true })} each and {pct(f.otherWinRate)} won.
        {f.sure === 'early' && ' This could still be chance. Treat it as something to watch.'}
      </div>
      <div className="row gap8" style={{ marginTop: 8 }}>
        <button className="btn xs" onClick={() => setOpen(!open)}>{open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} See the {f.trades.length} trades</button>
        {f.avg < 0 && <button className="btn xs" data-edit disabled={drill === f.key} onClick={() => onDrill(f.key)}><Target size={13} /> {drill === f.key ? 'Working on this' : 'Work on this'}</button>}
      </div>
      {open && <Trades ids={f.trades} all={all} onOpen={onOpen} />}
    </div>
  );
}

/** What the journal itself can prove, with the trades to check it by, and one drill measured from the day it starts. */
export default function Evidence({ trades, scope }) {
  const { state, setSetting } = useStore();
  const [trade, setTrade] = useState(null);
  const [showAfter, setShowAfter] = useState(false);
  const f = useMemo(() => findings(trades), [trades]);
  const drill = state.settings.coachDrill;
  const p = useMemo(() => (drill ? drillProgress(trades, drill.key, drill.since) : null), [trades, drill]);
  const start = (key) => setSetting('coachDrill', { key, since: todayKey() });
  const rate = (x) => (x.n ? x.hits / x.n : null);
  return (
    <div className="panel" style={{ width: '100%', marginTop: 40 }}>
      <div className="card-title">What your trades show</div>
      <div className="muted" style={{ fontSize: 13, marginTop: 4, lineHeight: 1.55 }}>
        {f.decisions ? <>{f.decisions} decisions from {fmtDate(f.from)} to {fmtDate(f.to)}{scope ? `, ${scope}` : ''}. A trade copied to several accounts counts as one decision, with its result per account. Worked out on this computer, without any AI.</> : 'No closed trades in this selection yet.'}
      </div>
      {p && (
        <div style={{ margin: '16px 0', padding: '14px 16px', background: 'var(--card-2)', border: '1px solid var(--border-2)', borderRadius: 'var(--r)' }}>
          <div className="row gap10"><Target size={16} className="accent" /><b className="grow" style={{ fontWeight: 500 }}>{p.drill}</b>
            <button className="icon-btn" data-edit title="Stop this drill" onClick={() => setSetting('coachDrill', null)}><X size={14} /></button></div>
          <div className="muted" style={{ fontSize: 13, marginTop: 6, lineHeight: 1.55 }}>
            Since {fmtDate(drill.since)}: {p.after.n ? <>{p.after.hits} of {p.after.n} decisions broke it ({pct(rate(p.after))}){p.before.n > 0 && <>, against {pct(rate(p.before))} before</>}. {p.after.hits > 0 && <>Those made {fmtMoney(p.after.pnl, { sign: true })} per account.</>}</> : 'no trades yet.'}
            {p.after.n > 0 && p.after.n < 20 && ' Give it 20 decisions before judging.'}
          </div>
          {p.after.hits > 0 && <button className="btn xs" style={{ marginTop: 8 }} onClick={() => setShowAfter(!showAfter)}>{showAfter ? 'Hide them' : 'See them'}</button>}
          {showAfter && <Trades ids={p.after.trades} all={trades} onOpen={setTrade} />}
        </div>
      )}
      {f.costs.map((x) => <Finding key={x.key} f={x} all={trades} onOpen={setTrade} drill={drill?.key} onDrill={start} />)}
      {f.pays.length > 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 18 }}>What worked better than the rest</div>}
      {f.pays.map((x) => <Finding key={x.key} f={x} all={trades} onOpen={setTrade} drill={drill?.key} onDrill={start} />)}
      {f.decisions > 0 && !f.costs.length && !f.pays.length && <div style={{ marginTop: 14, fontSize: 14 }}>Nothing stands out. {f.decisions < 50 ? 'There are too few trades to say much yet.' : `None of the ${f.tried} habits and times checked did clearly worse than the rest.`}</div>}
      {f.tried > 0 && f.costs.length > 0 && <div className="row gap8 muted" style={{ fontSize: 12.5, marginTop: 14 }}><TriangleAlert size={13} /> {f.tried} habits, hours and markets were checked, so one or two can look bad by luck. That is why “clear” asks for more proof.</div>}
      {trade && <TradeDrawer trade={trade} onClose={() => setTrade(null)} />}
    </div>
  );
}
