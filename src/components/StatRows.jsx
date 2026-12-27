// Lets any stat on a page open the trades it was worked out from.
import { useMemo, useState } from 'react';
import { StatTrades } from './StatInfo';
import { Modal, ModalHead, Money, Private } from './ui';
import { TradeDrawer } from './TradeForms';
import RecordProblems from './RecordProblems';
import { statRows, reconcile } from '../lib/statRows';
import { HEALTH, tradeHealth, feeWords } from '../lib/tradeHealth';
import { fmtDate, fmtTime12, closedAt } from '../lib/stats';

export default function StatRows({ trades, children }) {
  const [open, setOpen] = useState(null); // { key, name }
  const [trade, setTrade] = useState(null);
  const value = useMemo(() => ({ count: trades.length, show: (key, name) => setOpen({ key, name }) }), [trades.length]);
  const v = open && statRows(open.key, trades), sum = v && reconcile(v.rows);
  const health = useMemo(() => (open ? tradeHealth(trades) : new Map()), [open, trades]);
  const doubts = v ? v.rows.filter((t) => health.has(t.id)).length : 0;
  const sources = v ? [...new Set(v.rows.flatMap((t) => String(t.feeFrom || '').split(',')).filter(Boolean))].join(',') : '';
  return (
    <StatTrades.Provider value={value}>
      <RecordProblems trades={trades} />
      {children}
      <Modal open={!!open} onClose={() => setOpen(null)} width={720}>
        <ModalHead title={open?.name || ''} sub={v?.title} onClose={() => setOpen(null)} />
        {v && (
          <div className="modal-body col gap12">
            <div className="row gap16 wrap" style={{ fontSize: 13.5 }}>
              <span>{v.rows.length} trade{v.rows.length === 1 ? '' : 's'}: {sum.wins} won, {sum.losses} lost{sum.flat ? `, ${sum.flat} even` : ''}</span>
              <span className="muted">Before fees <Money v={sum.gross} /> − fees <Money v={sum.fees} /> = <b><Money v={sum.net} colored /></b></span>
            </div>
            {(v.left > 0 || sum.noFees > 0) && <div className="muted" style={{ fontSize: 12.5 }}>
              {v.left > 0 && `${v.left} other trade${v.left === 1 ? '' : 's'} in this view play no part in it. `}
              {sum.noFees > 0 && sum.noFees < v.rows.length && `${sum.noFees} of these have no fees recorded.`}</div>}
            {(doubts > 0 || sources) && <div style={{ fontSize: 12.5 }}>
              {doubts > 0 && <span className="warn">{doubts} of these {doubts === 1 ? 'is' : 'are'} not settled, marked below. </span>}
              {sources && <span className="muted">Fees on synced trades come from {feeWords(sources)}.</span>}</div>}
            <div style={{ maxHeight: '52vh', overflow: 'auto', borderTop: '1px solid var(--border)' }}>
              {v.rows.slice(0, 500).map((t) => (
                <button key={t.id} className="row gap12" style={{ width: '100%', padding: '8px 2px', fontSize: 13, borderBottom: '1px solid var(--border)', textAlign: 'left' }} onClick={() => setTrade(t)}>
                  <span className="muted" style={{ width: 176 }}>{fmtDate(closedAt(t))} · {fmtTime12(closedAt(t))}</span>
                  <span className="grow truncate">{t.direction} {t.qty} {t.symbol} <span className="muted"><Private>{t.accountId}</Private></span>{health.has(t.id) && <span className="warn"> · {health.get(t.id).map((k) => HEALTH[k].label).join(', ')}</span>}</span>
                  <Money v={t.pnl} colored />
                </button>
              ))}
              {v.rows.length > 500 && <div className="muted" style={{ fontSize: 12, padding: 8 }}>Latest 500 shown. The totals above cover all {v.rows.length}.</div>}
            </div>
          </div>
        )}
      </Modal>
      {trade && <TradeDrawer trade={trade} onClose={() => setTrade(null)} />}
    </StatTrades.Provider>
  );
}
