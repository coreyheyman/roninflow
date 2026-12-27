// Beside a total: the records behind it that still need checking, and a way to them.
import { useEffect, useMemo, useState } from 'react';
import { useStore, navigate } from '../store/store';
import { openProblems } from '../lib/tradeHealth';

export default function RecordProblems({ trades }) {
  const { state } = useStore();
  const [gaps, setGaps] = useState([]);
  const seen = state.settings.connect?.cursor, acct = state.settings.account;
  useEffect(() => {
    let live = true;
    (async () => { try { const r = await fetch('/api/connect/gaps', { cache: 'no-store' }); const j = r.ok ? await r.json() : null; if (live && j) setGaps(j.gaps || []); } catch { /* offline, or a view-only copy */ } })();
    return () => { live = false; };
  }, [seen]);
  const list = useMemo(() => {
    const here = new Set(trades.map((t) => t.accountId));
    return openProblems(trades, gaps.filter((g) => g.kind !== 'set' && (acct === 'all' ? here.has(g.account) : g.account === acct)));
  }, [trades, gaps, acct]);
  if (!list.length) return null;
  return (
    <div className="row gap8 wrap" style={{ fontSize: 13, margin: '0 0 14px' }}>
      <span className="muted">Not settled in these totals:</span>
      {list.map((p) => <button key={p.key} className="chip" onClick={() => navigate(p.key === 'gaps' ? 'journal' : `journal?issue=${p.key}`)}>{p.label} · {p.count}</button>)}
    </div>
  );
}
