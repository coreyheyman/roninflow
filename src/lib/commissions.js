// Commissions for trades that arrived without one (files like Tradovate's Performance report, platforms that don't
// send fees). Each account says how: detected from its own trades that do carry commissions (the default), set by you
// (one rate per contract per side, optionally per market), or off.
//
// A commission that came with the trade (from the platform, the file, or typed by you) is never replaced. One filled
// in here is marked on the trade (`feeEst`), so changing the rate or turning it off updates or removes it again.
import { rootSymbol } from './pairing.js';

const r2 = (v) => Math.round(v * 100) / 100;
export const marketOf = (t) => rootSymbol(String(t?.symbol || '')) || String(t?.symbol || '').toUpperCase();
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** The account's setting: { mode: 'auto' | 'manual' | 'off', perSide, markets: { MNQ: 0.37, … } }. */
export const commissionOf = (account) => ({ mode: 'auto', perSide: 0, markets: {}, ...(account?.commission || {}) });

/** The trade's commission was filled in here (and not changed since). */
const filled = (t) => t.feeEst > 0 && Math.abs((Number(t.fees) || 0) - t.feeEst) < 0.005;

/** A commission the trade came with: from the platform or file, or typed by you. It is never replaced. */
export const ownFee = (t) => (Number(t.fees) > 0 && !filled(t)) || (!(t.feeEst > 0) && /\b(broker|set|published)\b/.test(String(t.feeFrom || '')));

/**
 * Rates seen in trades that carry their own commission: per account and market, and per prop firm and market (for
 * accounts with none of their own yet). Each is { rate (per contract per side), n (trades it's from) }.
 */
export function detectRates(trades, accounts) {
  const byAcct = new Map(), byFirm = new Map();
  const firmOf = new Map((accounts || []).map((a) => [a.id, a.firm || null]));
  const push = (m, k, mk, v) => { if (!m.has(k)) m.set(k, new Map()); const x = m.get(k); if (!x.has(mk)) x.set(mk, []); x.get(mk).push(v); };
  for (const t of trades || []) {
    const qty = Math.abs(Number(t.qty) || 0);
    if (!qty || !t.exit || !ownFee(t) || !(Number(t.fees) > 0)) continue;
    const rate = Number(t.fees) / (qty * 2), mk = marketOf(t);
    if (!Number.isFinite(rate) || rate <= 0 || rate > 100) continue;
    push(byAcct, t.accountId, mk, rate);
    const firm = firmOf.get(t.accountId);
    if (firm) push(byFirm, firm, mk, rate);
  }
  const sum = (m) => new Map([...m].map(([k, x]) => [k, Object.fromEntries([...x].map(([mk, v]) => [mk, { rate: r2(median(v)), n: v.length }]))]));
  return { byAccount: sum(byAcct), byFirm: sum(byFirm) };
}

/** The rate (per contract per side) and where it's from, for one account and market — or null for none. */
export function rateFor(account, market, detected) {
  const c = commissionOf(account);
  if (c.mode === 'off') return null;
  if (c.mode === 'manual') {
    const v = Number(c.markets?.[market]);
    if (Number.isFinite(v) && v >= 0 && c.markets?.[market] !== '' && c.markets?.[market] != null) return v > 0 ? { rate: v, from: 'account' } : null;
    return Number(c.perSide) > 0 ? { rate: Number(c.perSide), from: 'account' } : null;
  }
  const own = detected?.byAccount.get(account?.id)?.[market];
  if (own) return { rate: own.rate, from: 'detected' };
  const firm = account?.firm && detected?.byFirm.get(account.firm)?.[market];
  return firm ? { rate: firm.rate, from: 'detected-firm' } : null;
}

let last = { trades: null, accounts: null };
/**
 * Fill in (or update, or take back) the commission of every closed trade without its own, from its account's setting.
 * Returns the same state when nothing changes, so it's cheap to run after every change.
 */
export function applyCommissions(state) {
  if (!state?.trades?.length) return state;
  if (state.trades === last.trades && state.accounts === last.accounts) return state;
  const detected = detectRates(state.trades, state.accounts);
  const acct = new Map((state.accounts || []).map((a) => [a.id, a]));
  let changed = false;
  const trades = state.trades.map((t) => {
    const prev = filled(t) ? t.feeEst : 0;
    if (!prev && t.feeEst > 0) { changed = true; const { feeEst: _drop, ...rest } = t; return { ...rest, feeFrom: 'set' }; } // you changed the fee: it's yours now
    if (ownFee(t) || !t.exit) return t;
    const qty = Math.abs(Number(t.qty) || 0);
    const r = qty && acct.has(t.accountId) ? rateFor(acct.get(t.accountId), marketOf(t), detected) : null;
    const est = r ? r2(r.rate * qty * 2) : 0;
    if (est === prev && (!est || t.feeFrom === r.from)) return t;
    changed = true;
    const pnl = r2((Number(t.pnl) || 0) + prev - est);
    if (!est) { const { feeEst: _drop, feeFrom: _from, ...rest } = t; return { ...rest, fees: 0, pnl }; }
    return { ...t, fees: est, feeEst: est, feeFrom: r.from, pnl };
  });
  const out = changed ? { ...state, trades } : state;
  last = { trades: out.trades, accounts: out.accounts };
  return out;
}
