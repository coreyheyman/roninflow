// The trades behind a number on the dashboard or a review, and how they add up to it.
import { closedAt, sortByClose, groupByDay, mostTraded } from './stats.js';

/** The fall behind Max Drawdown: every trade from just after the high to the low. */
function drawdownTrades(trades) {
  const list = sortByClose(trades);
  let c = 0, peak = 0, dd = 0, from = 0, best = [0, 0];
  list.forEach((t, i) => {
    c += t.pnl;
    if (c > peak) { peak = c; from = i + 1; }
    if (peak - c > dd) { dd = peak - c; best = [from, i + 1]; }
  });
  return list.slice(...best);
}

const DAYS = { bestDay: (a, b) => b.net - a.net, worstDay: (a, b) => a.net - b.net };

/** { title, rows, left } for a stat; `left` counts trades in view that play no part in it. */
export function statRows(key, trades) {
  let rows = trades, title = 'Every trade in this view';
  if (key === 'avgWin') { rows = trades.filter((t) => t.pnl > 0); title = 'Winning trades'; }
  else if (key === 'avgLoss') { rows = trades.filter((t) => t.pnl < 0); title = 'Losing trades'; }
  else if (key === 'maxDD' || key === 'romad') { rows = drawdownTrades(trades); title = 'The fall from the high to the low'; }
  else if (key === 'mostTraded') { const s = mostTraded(trades)[0]?.symbol; rows = trades.filter((t) => t.symbol === s); title = `Trades in ${s}`; }
  else if (DAYS[key]) { const d = groupByDay(trades).sort(DAYS[key])[0]; rows = d ? d.trades : []; title = d ? `Trades counted on ${d.date}` : ''; }
  return { title, rows: [...rows].sort((a, b) => closedAt(b).localeCompare(closedAt(a))), left: trades.length - rows.length };
}

/** Gross, fees and net of a set of trades. They always agree: net is what is stored, gross is net with fees put back. */
export function reconcile(rows) {
  const r2 = (v) => Math.round(v * 100) / 100 || 0;
  const net = r2(rows.reduce((s, t) => s + (t.pnl || 0), 0)), fees = r2(rows.reduce((s, t) => s + (t.fees || 0), 0));
  const flat = rows.filter((t) => !t.pnl).length;
  return { net, fees, gross: r2(net + fees), wins: rows.filter((t) => t.pnl > 0).length, losses: rows.filter((t) => t.pnl < 0).length, flat, noFees: rows.filter((t) => !(t.fees > 0)).length };
}
