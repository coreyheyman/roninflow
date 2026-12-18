import { riskState, riskOf } from './playbook.js';
import { balanceGap } from './balance.js';
import { accountDrawdown } from './accountDD.js';

export const WEEKDAYS = [1, 2, 3, 4, 5];
export const DEFAULT_ENFORCE = { on: false, setAtas: true, dll: null, trail: null, windows: [], days: WEEKDAYS, flatten: true, flattenLoss: true, flattenTarget: false, target: null, targetOpen: true, maxTrades: null, maxConsec: null, consecMin: null, maxContracts: null };

/** An account's enforcement settings, with defaults filled in. */
export const enforceOf = (state, id) => ({ ...DEFAULT_ENFORCE, ...(state.settings.riskEnforce?.[id] || {}) });

const pos = (v) => (Number(v) > 0 ? Number(v) : null);
const posInt = (v) => (Number(v) >= 1 ? Math.floor(Number(v)) : null);

/** Where an account stands in its risk plan right now. */
export function tierOf(state, id) {
  const account = state.accounts.find((a) => a.id === id);
  if (!account) return null;
  const trades = state.trades.filter((t) => t.accountId === id);
  return riskState(trades, { ...account, balanceGap: balanceGap(state, id) }, riskOf(state, id));
}

/** The rules the add-on applies for one account (null when enforcement is off for it). */
export function rulesFor(state, id) {
  const cfg = enforceOf(state, id);
  if (!cfg.on) return null;
  const r = tierOf(state, id);
  if (!r) return null;
  const tierDll = Number(r.tier.dailyLL) || 0;
  const dailyLoss = pos(cfg.dll) ?? tierDll;
  return {
    account: id,
    on: true,
    setAtas: cfg.setAtas !== false,
    tier: { name: r.tier.name, level: r.level, of: r.tiers.length, color: r.tier.color || '', dailyLL: tierDll, riskMin: Number(r.tier.riskMin) || 0, riskMax: Number(r.tier.riskMax) || 0 },
    dailyLoss,
    trail: pos(cfg.trail) ?? dailyLoss, // follows the daily loss limit unless you set your own
    windows: (cfg.windows || []).filter((w) => w?.from && w?.to),
    days: Array.isArray(cfg.days) ? cfg.days : WEEKDAYS,
    flatten: !!cfg.flatten,
    flattenLoss: cfg.flattenLoss !== false,
    target: pos(cfg.target),
    targetOpen: cfg.targetOpen !== false,
    flattenTarget: !!cfg.flattenTarget && pos(cfg.target) != null,
    maxTrades: posInt(cfg.maxTrades),
    maxConsec: posInt(cfg.maxConsec),
    consecMin: pos(cfg.consecMin) ?? 0,
    maxContracts: posInt(cfg.maxContracts),
  };
}

export function allRules(state) {
  return state.accounts.map((a) => rulesFor(state, a.id)).filter(Boolean);
}

/** Every account's tier and loss limits, for the RoninFlow Suite indicators (enforced or not). */
export function allTiers(state) {
  const out = {};
  for (const a of state.accounts) {
    try {
      const r = tierOf(state, a.id);
      if (!r) continue;
      const cfg = enforceOf(state, a.id);
      const dll = pos(cfg.dll) ?? (Number(r.tier.dailyLL) || 0);
      // the account's own goal posts as balances: the max-loss floor and the balance that passes it (chart markers)
      let floor = null, passAt = null;
      try { const dd = accountDrawdown(state, a); if (dd.maxDD > 0) floor = Math.round(dd.floor * 100) / 100; } catch { /* no drawdown rule */ }
      if (Number(a.profitTarget) > 0 && a.status !== 'Passed') passAt = (Number(a.initial) || 0) + Number(a.profitTarget);
      out[a.id] = { floor, passAt, name: r.tier.name, level: r.level, of: r.tiers.length, color: r.tier.color || '', dailyLoss: dll, trail: pos(cfg.trail) ?? dll, riskMin: Number(r.tier.riskMin) || 0, riskMax: Number(r.tier.riskMax) || 0, enforced: !!cfg.on, maxTrades: posInt(cfg.maxTrades), target: pos(cfg.target), targetOpen: cfg.targetOpen !== false, flattenLoss: !!cfg.on && cfg.flattenLoss !== false, flattenTarget: !!cfg.on && !!cfg.flattenTarget && pos(cfg.target) != null };
    } catch { /* an account without trades yet */ }
  }
  return out;
}
