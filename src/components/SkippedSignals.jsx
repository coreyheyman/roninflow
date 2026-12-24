import React, { useState } from 'react';

/** Signals a backtest saw and did not trade, by reason. A rule that never gets to trade looks the same as one that never fires. */
export default function SkippedSignals({ skips, trades = 0, desktop = false, onShow }) {
  const [open, setOpen] = useState(null);
  if (!skips?.total) return null;
  const rows = Object.entries(skips.counts).sort((a, b) => b[1] - a[1]);
  const list = open ? skips.list.filter((s) => s.r === open).slice(-100).reverse() : [];
  const button = desktop ? 'rfx-lab-add' : 'btn sm';
  return <div style={{ marginBlock: 10, fontSize: 12, lineHeight: 1.55 }}>
    <b>Signals not traded · {skips.total.toLocaleString()}</b> <span style={{ opacity: .8 }}>against {trades.toLocaleString()} trade{trades === 1 ? '' : 's'} taken</span>
    <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>{rows.map(([why, n]) => <div key={why} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <span style={{ flex: '1 1 auto', minWidth: 0 }}>{why}</span>
      <i aria-hidden="true" style={{ height: 6, width: `${Math.max(2, 90 * n / rows[0][1])}px`, borderRadius: 3, background: 'currentColor', opacity: .45 }} />
      <span style={{ minWidth: 44, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{n.toLocaleString()}</span>
      <button type="button" className={button} aria-expanded={open === why} onClick={() => setOpen(open === why ? null : why)}>{open === why ? 'Hide' : 'List'}</button>
    </div>)}</div>
    {open && <div style={{ maxHeight: 170, overflow: 'auto', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
      {list.map((s, i) => <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{new Date(s.t * 1000).toLocaleString()} · {s.d > 0 ? 'Long' : 'Short'}
        {onShow && <button type="button" className={button} onClick={() => onShow(s)}>Show</button>}</div>)}
      {!list.length && <div>These happened too early in the test to be listed. Only the latest 600 are kept.</div>}
      {list.length > 0 && list.length < skips.counts[open] && <div style={{ opacity: .8 }}>Latest {list.length} of {skips.counts[open].toLocaleString()}.</div>}
    </div>}
    <div style={{ opacity: .8, marginTop: 4 }}>A signal that repeats on every bar while you are in a trade is counted each time.</div>
  </div>;
}
