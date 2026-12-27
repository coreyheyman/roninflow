import { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Modal, ModalHead, Private, useToast } from './ui';
import { fmtMoney, todayKey } from '../lib/stats';
import { firmOf } from '../lib/partners';
import { RULE_FIELDS, cleanRules, payoutCheck } from '../lib/payoutRules';

/** Enter a firm's payout rules once and use them for its other accounts too. */
export function PayoutRulesModal({ accountId, onClose }) {
  const { state, updateAccount } = useStore();
  const toast = useToast();
  const [id, setId] = useState(accountId || state.accounts.find((a) => a.status === 'Funded')?.id || state.accounts[0]?.id || '');
  const a = state.accounts.find((x) => x.id === id);
  const [f, setF] = useState(() => ({ ...(a?.payoutRules || {}) }));
  const [also, setAlso] = useState([]);
  const firm = firmOf(a);
  const others = state.accounts.filter((x) => x.id !== id && x.status !== 'Breached' && firm && firmOf(x)?.id === firm.id);
  const pick = (next) => { setId(next); setF({ ...(state.accounts.find((x) => x.id === next)?.payoutRules || {}) }); setAlso([]); };
  const save = () => {
    const rules = cleanRules(f);
    for (const x of [id, ...also]) updateAccount(x, { payoutRules: rules });
    toast(rules ? 'Payout rules saved' : 'Payout rules removed');
    onClose();
  };
  return (
    <Modal open onClose={onClose} width={620}>
      <ModalHead title="Payout rules" sub="Copy them from your firm. Leave out any rule it doesn’t have." onClose={onClose} />
      <div className="modal-body form-grid">
        <div className="field full"><label className="label">Account</label>
          <select className="select" value={id} onChange={(e) => pick(e.target.value)}>{state.accounts.map((x) => <option key={x.id} value={x.id}>{x.name || x.id} · {x.status}</option>)}</select>
        </div>
        {RULE_FIELDS.map((r) => (
          <div key={r.id} className="field"><label className="label" htmlFor={`pr-${r.id}`}>{r.label}</label>
            <input id={`pr-${r.id}`} className="input" type="number" min="0" step="any" value={f[r.id] ?? ''} placeholder={r.hint} onChange={(e) => setF((x) => ({ ...x, [r.id]: e.target.value }))} /></div>
        ))}
        {others.length > 0 && <div className="field full"><label className="label">Use the same rules for your other {firm.name} accounts</label>
          <div className="row gap6 wrap">{others.map((x) => <button key={x.id} type="button" className={`chip ${also.includes(x.id) ? 'on' : ''}`} aria-pressed={also.includes(x.id)} onClick={() => setAlso((l) => (l.includes(x.id) ? l.filter((y) => y !== x.id) : [...l, x.id]))}>{x.name || x.id}</button>)}</div></div>}
        <div className="full muted" style={{ fontSize: 12.5 }}>Firms change these rules, and they differ by plan and account size, so none are filled in for you.</div>
      </div>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn white" disabled={!a} onClick={save}>Save</button></div>
    </Modal>
  );
}

const Num = ({ i, v }) => (i.money ? <Private>{fmtMoney(v)}</Private> : <>{v}{i.id === 'best' ? '%' : ''}</>);
/** Each rule with where the account stands. */
export function RuleList({ check }) {
  return (
    <div className="col gap4" style={{ fontSize: 13 }}>
      {check.items.map((i) => (
        <div key={i.id} className="row gap8" style={{ alignItems: 'baseline' }}>
          <span className={i.ok ? 'pos' : 'warn'} aria-label={i.ok ? 'Met' : 'Not met'} style={{ alignSelf: 'center', display: 'inline-flex' }}>{i.ok ? <Check size={13} /> : <X size={13} />}</span>
          <span>{i.label}: {i.have === null ? 'no profit yet' : <Num i={i} v={i.have} />}<span className="muted">{i.id === 'best' ? ', at most ' : i.money && i.need < 1 ? '' : ', needs '}{i.money && i.need < 1 ? '' : <Num i={i} v={i.need} />}{i.more > 0 && <>. <Private>{fmtMoney(i.more)}</Private> more profit on other days brings it under</>}</span></span>
        </div>
      ))}
    </div>
  );
}

/** Accounts with rules, and what each still needs before a payout. */
export function PayoutReadiness({ onRules, onRequest }) {
  const { state } = useStore();
  const rows = useMemo(() => state.accounts.filter((a) => a.status !== 'Breached').map((a) => [a, payoutCheck(state, a, todayKey())]).filter(([, c]) => c).sort((x, y) => y[1].ready - x[1].ready), [state]);
  if (!rows.length) return null;
  return (
    <div className="panel" style={{ marginBottom: 18, padding: '14px 20px' }}>
      <div style={{ fontWeight: 500, marginBottom: 4 }}>Ready for a payout?</div>
      <div className="muted" style={{ fontSize: 12.5 }}>Checked against the rules you entered, using the trades in this journal. Your firm’s own page decides.</div>
      {rows.map(([a, c]) => (
        <div key={a.id} className="row gap16 wrap payout-ready" style={{ borderTop: '1px solid var(--border)', marginTop: 12, paddingTop: 12, alignItems: 'flex-start' }}>
          <div style={{ width: 210 }}>
            <div style={{ fontWeight: 500 }}><Private>{a.name || a.id}</Private></div>
            <div className={c.ready ? 'pos' : 'muted'} style={{ fontSize: 13, marginTop: 2 }}>{c.ready ? 'Meets your rules' : `${c.items.filter((i) => !i.ok).length} not met yet`}</div>
            {c.available > 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>Up to <Private>{fmtMoney(c.available)}</Private>{c.yours !== null && <>, about <Private>{fmtMoney(c.yours)}</Private> for you</>}</div>}
            {c.waiting > 0 && <div className="muted" style={{ fontSize: 12.5 }}>After <Private>{fmtMoney(c.waiting)}</Private> already asked for</div>}
            {!c.live && <div className="muted" style={{ fontSize: 12 }}>No live balance, so worked out from your trades</div>}
          </div>
          <div className="grow"><RuleList check={c} /></div>
          <div className="row gap6"><button className="btn xs" data-edit onClick={() => onRules(a.id)}>Rules</button>
            <button className="btn xs" data-edit onClick={() => onRequest({ accountId: a.id, status: 'Pending', gross: c.available || '', amount: c.yours ?? c.available ?? '' })}>Add request</button></div>
        </div>
      ))}
    </div>
  );
}
