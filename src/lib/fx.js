// Trades recorded in another currency, changed to US dollars at the rate of the day they closed (European Central Bank,
// through frankfurter.dev). What the file said is kept on the trade (`fx`), so it can be checked and undone.
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const dayOf = (t) => String(t.exit || t.entry || '').slice(0, 10);
const back = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);

/** { 'YYYY-MM-DD': dollars for one unit } for the days these trades closed on, and a week before for weekends and holidays. */
export async function fetchRates(code, trades, get = fetch) {
  const days = trades.map(dayOf).filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).sort();
  if (!days.length) return {};
  const r = await get(`https://api.frankfurter.dev/v1/${back(days[0], 8)}..${days[days.length - 1]}?base=${code}&symbols=USD`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`No ${code} rates came back (${r.status}).`);
  const out = {};
  for (const [d, x] of Object.entries((await r.json()).rates || {})) if (Number(x.USD) > 0) out[d] = Number(x.USD);
  if (!Object.keys(out).length) throw new Error(`No ${code} rates came back.`);
  return out;
}

/** The rate for a day: that day's, or the last one before it, at most a week old. Null when there is none. */
export function rateOn(rates, day) {
  for (let i = 0; i < 8; i++) { const d = back(day, i); if (rates[d]) return { rate: rates[d], day: d }; }
  return null;
}

/** The trade in dollars, or null without a rate for its day: never counted one for one. */
export function toDollars(t, code, rates) {
  const r = rateOn(rates, dayOf(t));
  if (!r) return null;
  const pnl = Number(t.pnl), fees = Number(t.fees) || 0;
  return { ...t, pnl: r2(pnl * r.rate), fees: r2(fees * r.rate), fx: { code, rate: r.rate, day: r.day, pnl, fees } };
}

/** Whether the result still is the converted one: a broker's own record or your edit can have replaced it since. */
export const stillConverted = (t) => !!t?.fx && r2(t.fx.pnl * t.fx.rate) === r2(t.pnl);

/** Trades on this account you can change: only imported ones and ones you typed in. Synced trades arrive in dollars already. */
export const convertible = (trades, accountId) => trades.filter((t) => t.accountId === accountId && !t.connId && !t.atasId && !t.fx);

export function convertPast(state, accountId, code, rates) {
  const ids = new Set(convertible(state.trades, accountId).map((t) => t.id));
  return { ...state, trades: state.trades.map((t) => (ids.has(t.id) ? toDollars(t, code, rates) || t : t)) };
}
export function undoConvert(state, accountId) {
  return { ...state, trades: state.trades.map((t) => {
    if (t.accountId !== accountId || !stillConverted(t)) return t;
    const { fx, ...rest } = t;
    return { ...rest, pnl: fx.pnl, fees: fx.fees };
  }) };
}
