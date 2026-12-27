import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash, HandCoins } from 'lucide-react';
import { useStore, navigate } from '../store/store';
import { Modal, ModalHead, Private, Confirm, useToast, Popover, DateRange } from '../components/ui';
import { fmtDate, fmtMoney, todayKey } from '../lib/stats';
import { PAYOUT_STATUSES, PAYOUT_METHODS, portfolioStats, accountBought, feeLog, costsIn, payoutStep, sinceLastPayout } from '../lib/accountStats';
import { withdrawnFrom, balanceDrops } from '../lib/balance';
import { PayoutReadiness, PayoutRulesModal, RuleList } from '../components/PayoutRules';
import { payoutCheck } from '../lib/payoutRules';

const query = () => new URLSearchParams((window.location.hash.split('?')[1] || ''));
const STATUS_CLS = { Paid: 'Active', Pending: 'Passed', Rejected: 'Breached' }; // reuse the account status pill colours

/** What the account has done since its last payout, next to a new request. */
function SinceLast({ accountId, editing, known }) {
  const { state } = useStore();
  const a = state.accounts.find((x) => x.id === accountId);
  const f = useMemo(() => a && sinceLastPayout(a, (state.payouts || []).filter((p) => p.id !== editing), state.trades), [a, state.payouts, state.trades, editing]);
  if (!f || !f.days) return null;
  return (
    <div className="full muted" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
      {f.since ? `Since the last payout on ${fmtDate(f.since)}` : 'Since the account started'}: <Private>{fmtMoney(f.net, { sign: true })}</Private> over {f.days} trading day{f.days === 1 ? '' : 's'}, {f.green} of them green{f.bestShare !== null ? <>. The best day was {Math.round(f.bestShare)}% of the profit</> : ''}. {known ? '' : 'Check your firm’s own rules: they aren’t known here.'}
    </div>
  );
}

function PayoutForm({ payout, presetAccount, preset, onClose }) {
  const { state, addPayout, updatePayout } = useStore();
  const toast = useToast();
  // funded / passed accounts first, then the rest
  const accounts = useMemo(() => {
    const rank = { Funded: 0, Passed: 1, Active: 2, Breached: 3 };
    return [...state.accounts].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  }, [state.accounts]);
  const [f, setF] = useState(() => payout || {
    accountId: presetAccount || accounts.find((a) => a.status === 'Funded')?.id || accounts[0]?.id || '',
    amount: '', gross: '', date: todayKey(), status: 'Paid', method: 'Rise', notes: '', ...preset,
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const amount = Number(f.amount);
  const gross = Number(f.gross);
  const split = gross > 0 && amount > 0 ? (amount / gross) * 100 : null;
  const ok = f.accountId && amount > 0 && f.date;
  const check = useMemo(() => payoutCheck(state, state.accounts.find((a) => a.id === f.accountId), todayKey(), { except: payout?.id }), [state, f.accountId, payout?.id]);
  const save = () => {
    const rec = { ...f, amount, gross: f.gross === '' ? null : gross };
    // a change of status is dated like one made from the list, but a date you typed yourself stays
    if (payout) updatePayout(payout.id, { ...rec, ...(payout.status !== rec.status ? { ...payoutStep(payout, rec.status, rec.date), date: rec.date } : {}) });
    else addPayout({ ...rec, requestedAt: rec.date, history: [{ status: rec.status, at: new Date().toISOString() }] });
    toast(payout ? 'Payout updated' : `Payout of ${fmtMoney(amount, { dp: 0 })} added`);
    onClose();
  };
  return (
    <Modal open onClose={onClose} width={600}>
      <ModalHead title={payout ? 'Edit payout' : 'Add payout'} sub="Money paid out to you from a funded account" onClose={onClose} />
      <div className="modal-body form-grid">
        <div className="field full">
          <label className="label">Account</label>
          <select className="select" value={f.accountId} onChange={set('accountId')}>
            {!accounts.some((a) => a.id === f.accountId) && f.accountId && <option value={f.accountId}>{f.accountId} (deleted)</option>}
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name || a.id} · {a.status}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="label">Amount received (USD)</label>
          <input className="input" type="number" min="0" step="0.01" autoFocus value={f.amount} onChange={set('amount')} placeholder="What landed in your account" />
        </div>
        <div className="field">
          <label className="label">Gross requested (USD) <span className="muted">optional</span></label>
          <input className="input" type="number" min="0" step="0.01" value={f.gross ?? ''} onChange={set('gross')} placeholder="Before the firm's split / fees" />
          {split != null && <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>You kept {split.toFixed(0)}%</span>}
        </div>
        <div className="field"><label className="label">Date</label><input className="input" type="date" value={f.date} onChange={set('date')} /></div>
        <div className="field"><label className="label">Status</label><select className="select" value={f.status} onChange={set('status')}>{PAYOUT_STATUSES.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field full"><label className="label">Method</label>
          <div className="row gap6 wrap">{PAYOUT_METHODS.map((m) => <button key={m} type="button" className={`chip ${f.method === m ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, method: m }))}>{m}</button>)}</div>
        </div>
        <div className="field full"><label className="label">Did it come out of this account’s balance?</label>
          <select className="select" value={f.fromBalance === true ? 'yes' : f.fromBalance === false ? 'no' : 'auto'} onChange={(e) => setF((x) => ({ ...x, fromBalance: e.target.value === 'auto' ? undefined : e.target.value === 'yes' }))}>
            <option value="auto">Work it out from the balance</option><option value="yes">Yes, the balance went down</option><option value="no">No, the firm paid it separately</option>
          </select>
          <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>Money you took out is never counted as a trading loss or a drawdown.</span>
        </div>
        <SinceLast accountId={f.accountId} editing={payout?.id} known={!!check} />
        {check && f.status === 'Pending' && <div className="full"><div className="label">Your rules for this account</div><RuleList check={check} />{gross > 0 && check.available !== null && gross > check.available + 0.005 && <div className="warn" style={{ fontSize: 13, marginTop: 6 }}>More than the {fmtMoney(check.available)} your rules leave to take out.</div>}</div>}
        <div className="field full"><label className="label">Notes</label><textarea className="textarea" style={{ minHeight: 70 }} value={f.notes} onChange={set('notes')} placeholder="Payout cycle, anything worth remembering…" /></div>
        {f.status !== 'Paid' && <div className="full muted" style={{ fontSize: 12.5 }}>Only payouts marked <b>Paid</b> count toward your return on investment. Pending ones are shown separately.</div>}
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn white" disabled={!ok} onClick={save}>{payout ? 'Save' : 'Add payout'}</button>
      </div>
    </Modal>
  );
}

export default function Payouts() {
  const { state, deletePayout, setPayoutStatus, updatePayout, setSetting } = useStore();
  const toast = useToast();
  const payouts = state.payouts || [];
  const [form, setForm] = useState(null); // { payout?, account? }
  const [del, setDel] = useState(null);
  const [rules, setRules] = useState(null); // { account? }
  const [acct, setAcct] = useState('all');

  // "Add payout" from an account's ⋮ menu lands here with ?account=…&add=1
  useEffect(() => {
    const q = query();
    if (q.get('add')) { setForm({ account: q.get('account') || null }); navigate('payouts'); }
  }, []);

  const [range, setRange] = useState({ from: null, to: null });
  const ranged = !!(range.from || range.to);
  const inR = (k) => !ranged || (!!k && (!range.from || k.slice(0, 10) >= range.from) && (!range.to || k.slice(0, 10) <= range.to));
  // in a period: payouts received in it, and the accounts bought in it (their cost)
  const periodPayouts = useMemo(() => payouts.filter((p) => inR(p.date)), [payouts, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const periodAccounts = useMemo(() => (ranged ? state.accounts.filter((a) => inR(accountBought(a)) || feeLog(a).some((f) => inR(f.date))).map((a) => costsIn(a, inR)) : state.accounts), [state.accounts, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = useMemo(() => portfolioStats(periodAccounts, periodPayouts, state.trades), [periodAccounts, periodPayouts, state.trades]);
  const list = useMemo(() => periodPayouts.filter((p) => acct === 'all' || p.accountId === acct).sort((a, b) => (b.date || '').localeCompare(a.date || '')), [periodPayouts, acct]);
  const name = (id) => state.accounts.find((a) => a.id === id)?.name || id;
  const outOf = useMemo(() => state.accounts.map((a) => [a, withdrawnFrom(state, a.id, state.settings.sync?.balances?.[a.id]?.at)]).filter(([, v]) => v > 0), [state]);
  const drops = useMemo(() => balanceDrops(state, todayKey()), [state]);
  const usedAccounts = [...new Set(payouts.map((p) => p.accountId))];
  const M = ({ v, sign }) => <Private>{fmtMoney(v, { dp: 0, sign })}</Private>;
  const yearPaid = payouts.filter((p) => p.status === 'Paid' && (p.date || '').startsWith(String(new Date().getFullYear()))).reduce((s, p) => s + Number(p.amount || 0), 0);

  return (
    <div className="page">
      <div className="row between wrap gap12" style={{ marginBottom: 6 }}>
        <div className="page-title" style={{ marginBottom: 12 }}>Payouts</div>
        <div className="row gap8 wrap">
          <DateRange value={range} onChange={setRange} />
          {state.accounts.length > 0 && <button className="btn" data-edit onClick={() => setRules({})}>Payout rules</button>}
          <button className="btn white" onClick={() => setForm({})}><Plus size={16} /> Add payout</button>
        </div>
      </div>

      <div className="rv-tiles acct-kpis" style={{ marginBottom: 22 }}>
        <div className="rv-tile pos"><div className="rv-tile-l">Total received</div><div className="rv-tile-v"><M v={st.paid} /></div><div className="rv-tile-s">{st.payouts} payout{st.payouts === 1 ? '' : 's'}{ranged ? ' in this period' : ''}</div></div>
        {ranged
          ? <div className="rv-tile"><div className="rv-tile-l">Account costs</div><div className="rv-tile-v"><M v={st.spent} /></div><div className="rv-tile-s">accounts bought and fees paid in this period</div></div>
          : <div className="rv-tile"><div className="rv-tile-l">This year</div><div className="rv-tile-v"><M v={yearPaid} /></div><div className="rv-tile-s">{new Date().getFullYear()}</div></div>}
        <div className="rv-tile"><div className="rv-tile-l">Average payout</div><div className="rv-tile-v"><M v={st.avgPayout} /></div><div className="rv-tile-s">paid payouts only</div></div>
        <div className={`rv-tile ${st.pending ? 'warn' : ''}`}><div className="rv-tile-l">Pending</div><div className="rv-tile-v"><M v={st.pending} /></div><div className="rv-tile-s">requested, not received</div></div>
        <div className={`rv-tile ${st.net > 0 ? 'pos' : st.net < 0 ? 'neg' : ''}`}><div className="rv-tile-l">Net after account costs</div><div className="rv-tile-v"><M v={st.net} sign /></div><div className="rv-tile-s">spent <M v={st.spent} /> on accounts</div></div>
        <div className={`rv-tile ${st.roi == null ? '' : st.roi >= 0 ? 'pos' : 'neg'}`} style={{ cursor: 'pointer' }} onClick={() => navigate('accounts')} title="See costs & ROI on the Accounts page">
          <div className="rv-tile-l">Return on investment</div><div className="rv-tile-v">{st.roi == null ? '—' : `${st.roi >= 0 ? '+' : ''}${st.roi.toFixed(1)}%`}</div><div className="rv-tile-s">{st.spent ? 'see Accounts → Costs & ROI' : 'add account costs to see ROI'}</div>
        </div>
      </div>

      <PayoutReadiness onRules={(account) => setRules({ account })} onRequest={(preset) => setForm({ preset })} />

      {drops.length > 0 && (
        <div className="panel" style={{ marginBottom: 18, padding: '14px 20px' }}>
          <div style={{ fontWeight: 500, marginBottom: 4 }}>Balance drops your trades don’t explain</div>
          <div className="muted" style={{ fontSize: 12.5 }}>Usually a payout leaving the account. It can also be a fee, a reset or a trade that is missing here.</div>
          {drops.slice(0, 8).map((x) => (
            <div key={`${x.accountId}|${x.d}`} className="row gap12 wrap" style={{ borderTop: '1px solid var(--border)', marginTop: 10, paddingTop: 10, fontSize: 13.5 }}>
              <span className="grow"><b style={{ fontWeight: 500 }}><Private>{name(x.accountId)}</Private></b> fell <M v={x.amount} /> on {fmtDate(x.d)}{x.payout && <span className="muted">, which fits the payout you asked for on {fmtDate(x.payout.requestedAt || x.payout.date)}</span>}</span>
              {x.payout
                ? <button className="btn xs" data-edit onClick={() => { updatePayout(x.payout.id, { ...payoutStep(x.payout, 'Paid', x.d), fromBalance: true, ...(Number(x.payout.gross) > 0 ? {} : { gross: x.amount }) }); toast('Payout marked as paid'); }}>Mark it paid</button>
                : <button className="btn xs" data-edit onClick={() => setForm({ preset: { accountId: x.accountId, gross: x.amount, date: x.d, fromBalance: true } })}>Add as a payout</button>}
              <button className="btn xs" data-edit onClick={() => setSetting('notPayouts', (l) => [...(l || []), `${x.accountId}|${x.d}`].slice(-300))}>Not a payout</button>
            </div>
          ))}
          {drops.length > 8 && <div className="muted" style={{ fontSize: 12, marginTop: 10 }}>{drops.length - 8} older ones follow once these are answered.</div>}
        </div>
      )}

      {payouts.length === 0 ? (
        <div className="panel empty">
          <HandCoins size={34} className="muted" />
          <div style={{ color: 'var(--fg)', fontSize: 16, fontWeight: 500 }}>No payouts yet</div>
          <div style={{ maxWidth: 420 }}>Log each payout you receive from a funded account. Together with what your accounts cost, it works out your return on investment.</div>
          <button className="btn white" onClick={() => setForm({})}><Plus size={16} /> Add your first payout</button>
        </div>
      ) : (
        <>
          {usedAccounts.length > 1 && (
            <div className="toolbar">
              <Popover trigger={({ toggle }) => <button className="btn" onClick={toggle}>{acct === 'all' ? 'All accounts' : name(acct)}</button>}>
                {(close) => ['all', ...usedAccounts].map((id) => <button key={id} className={`pop-item ${acct === id ? 'on' : ''}`} onClick={() => { setAcct(id); close(); }}>{id === 'all' ? 'All accounts' : name(id)}</button>)}
              </Popover>
            </div>
          )}
          {outOf.length > 0 && !ranged && <p className="muted" style={{ fontSize: 12.5, margin: '0 0 14px' }}>Paid payouts so far, before any split: {outOf.map(([a, v], i) => <span key={a.id}>{i ? ' · ' : ''}{a.name || a.id} <Private>{fmtMoney(v, { dp: 0 })}</Private></span>)}. Accounts shows whether each one came out of the balance.</p>}
          {list.length === 0 && <div className="panel empty" style={{ marginBottom: 16 }}>No payouts in this period.</div>}
          <div className="tbl-wrap" style={list.length ? undefined : { display: 'none' }}>
            <table className="tbl">
              <thead><tr>{['Date', 'Account', 'Received', 'Gross', 'Status', 'Method', 'Notes', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.id} onClick={() => setForm({ payout: p })}>
                    <td>{p.date ? fmtDate(p.date) : '—'}{p.requestedAt && p.requestedAt !== p.date && <div className="muted" style={{ fontSize: 11.5 }}>asked {fmtDate(p.requestedAt)}</div>}</td>
                    <td style={{ fontWeight: 500 }}>{name(p.accountId)}</td>
                    <td className={p.status === 'Paid' ? 'pos' : p.status === 'Pending' ? 'warn' : 'muted'} style={{ fontWeight: 500 }}><M v={Number(p.amount)} /></td>
                    <td className="muted">{p.gross ? <M v={Number(p.gross)} /> : '—'}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Popover trigger={({ toggle }) => <button className={`status ${STATUS_CLS[p.status] || ''}`} onClick={toggle} title="Change status">{p.status}</button>}>
                        {(close) => PAYOUT_STATUSES.map((x) => <button key={x} className={`pop-item ${p.status === x ? 'on' : ''}`} onClick={() => { setPayoutStatus(p.id, x); close(); if (x === 'Paid' && p.status !== 'Paid') toast('Marked as paid today. Open it to change the date.'); }}>{x}</button>)}
                      </Popover>
                    </td>
                    <td className="muted">{p.method || '—'}</td>
                    <td className="muted truncate" style={{ maxWidth: 260 }}>{p.notes || ''}</td>
                    <td onClick={(e) => e.stopPropagation()} style={{ width: 90 }}>
                      <div className="row gap4" style={{ justifyContent: 'flex-end' }}>
                        <button className="icon-btn" title="Edit" onClick={() => setForm({ payout: p })}><Pencil size={14} /></button>
                        <button className="icon-btn" title="Delete" onClick={() => setDel(p)}><Trash size={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {form && <PayoutForm payout={form.payout} presetAccount={form.account} preset={form.preset} onClose={() => setForm(null)} />}
      {rules && <PayoutRulesModal accountId={rules.account} onClose={() => setRules(null)} />}
      <Confirm open={!!del} title="Delete payout?" body={del ? `${fmtMoney(Number(del.amount), { dp: 0 })} from ${name(del.accountId)} on ${fmtDate(del.date)} will be removed.` : ''} onCancel={() => setDel(null)} onConfirm={() => { deletePayout(del.id); setDel(null); toast('Payout deleted'); }} />
    </div>
  );
}
