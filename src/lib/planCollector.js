// Works out each ATAS trade's plan from the orders recorded around it — the first stop and target, where they
// ended up, how often they moved, the planned R — and saves it on the trade (trade.plan; null = no stop or target).
import { useEffect, useRef } from 'react';
import { useStore } from '../store/store';
import { IS_VIEWER } from './shareMode';
import { IS_DEMO } from './demoMode';
import { orderSegments, classify, tradePlan, fetchOrders, tradesWindow, pendingPlanGroups } from './orderTrail';

const GROUPS = 12; // (account, symbol, day) lookups per pass

export function usePlanCollector() {
  const store = useStore();
  const ref = useRef(store);
  ref.current = store;
  useEffect(() => {
    if (IS_VIEWER || IS_DEMO) return undefined;
    let busy = false, alive = true, off = false, since;
    const run = async () => {
      if (busy || off || document.hidden) return;
      const { state, updateTrade, storage } = ref.current;
      if (!state?.trades || storage?.mode === 'checking') return;
      busy = true;
      try {
        // first ask when recording started (nothing recorded here → this copy has no orders to look at)
        if (since === undefined) {
          const probe = await fetchOrders({ from: Date.now() - 60e3, to: Date.now() });
          if (probe.since == null) { since = undefined; return; }
          since = probe.since;
        }
        for (const group of pendingPlanGroups(state.trades, Date.now(), since).slice(0, GROUPS)) {
          if (!alive) return;
          const w = tradesWindow(group);
          const ev = await fetchOrders({ ...w, account: group[0].accountId, symbol: group[0].symbol });
          const segs = classify(orderSegments(ev), group);
          for (const t of group) updateTrade(t.id, { plan: tradePlan(t, segs) });
        }
      } catch { /* try again next pass */ } finally { busy = false; }
    };
    const first = setTimeout(run, 8000);
    const iv = setInterval(run, 120e3);
    return () => { alive = false; off = true; clearTimeout(first); clearInterval(iv); };
  }, []);
}
