import { useState } from 'react';
import { useStore } from '../store/store';
import { Modal, ModalHead, useToast } from './ui';
import { convertible, convertPast, fetchRates, stillConverted, toDollars, undoConvert } from '../lib/fx';

// the currencies the European Central Bank publishes a dollar rate for
export const FX_CODES = ['EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'JPY', 'HKD', 'SGD', 'SEK', 'NOK', 'DKK', 'PLN', 'MXN', 'BRL', 'ZAR', 'INR', 'CNY'];

/** Trades already in the journal whose results are in another currency. */
export default function PastCurrency({ account, onClose }) {
  const { state, update } = useStore();
  const toast = useToast();
  const [code, setCode] = useState('EUR');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const list = convertible(state.trades, account.id), done = state.trades.filter((t) => t.accountId === account.id && stillConverted(t)).length;
  const run = async () => {
    setBusy(true); setErr('');
    try {
      const rates = await fetchRates(code, list), n = list.filter((t) => toDollars(t, code, rates)).length;
      update((s) => convertPast(s, account.id, code, rates));
      toast(n === list.length ? `${n} trades changed to dollars` : `${n} of ${list.length} trades changed. The rest have no rate for their day.`);
      onClose();
    } catch (e) { setErr(`${e.message} Nothing was changed.`); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} width={520}>
      <ModalHead title="Trades in another currency" sub={account.name || account.id} onClose={onClose} />
      <div className="modal-body col gap12" style={{ fontSize: 13.5 }}>
        <div className="muted">The journal counts in US dollars. If these results were recorded in another currency, change each to dollars at the rate of the day it closed. Trades synced from your broker aren’t touched, because they already arrive in dollars.</div>
        <label className="field"><span className="label">These trades were recorded in</span>
          <select className="select" value={code} onChange={(e) => setCode(e.target.value)}>{FX_CODES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <div>{list.length ? `${list.length} trade${list.length === 1 ? '' : 's'} would change.` : 'No imported or hand-entered trades to change here.'}</div>
        {err && <div className="neg" role="alert">{err}</div>}
      </div>
      <div className="modal-foot">
        {done > 0 && <button className="btn" onClick={() => { update((s) => undoConvert(s, account.id)); toast('Original amounts are back'); onClose(); }}>Put {done} back</button>}
        <div className="grow" /><button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn white" disabled={busy || !list.length} onClick={run}>{busy ? 'Getting rates…' : 'Change to dollars'}</button>
      </div>
    </Modal>
  );
}
