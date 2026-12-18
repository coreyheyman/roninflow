// Risk enforcement in ATAS: each account's rules, worked out from its risk tier and Settings → Risk enforcement, and
// sent to the journal server (risk-enforce.js) for the Journal Sync add-on to apply.
import { useEffect, useRef, useState } from 'react';
import { homeTimeZone } from './stats.js';
import { IS_RFX } from './rfxHost.js';
import { allRules, allTiers } from './riskRules.js';
export * from './riskRules.js';

/** Keeps the journal server's copy of the rules up to date while the app is open (tiers move as days close). */
export function useRiskEnforceSync(state, enabled) {
  // The embedded server publishes the committed version, even with every view closed.
  enabled = enabled && !IS_RFX;
  const last = useRef('');
  const at = useRef(0);
  const [tick, setTick] = useState(0);
  useEffect(() => { if (!enabled) return undefined; const iv = setInterval(() => setTick((n) => n + 1), 60e3); return () => clearInterval(iv); }, [enabled]); // a new day moves tiers
  const json = enabled ? JSON.stringify({ tz: homeTimeZone(), accounts: allRules(state), tiers: allTiers(state) }) : '';
  useEffect(() => {
    if (!enabled) return undefined;
    const send = (force) => {
      if (!force && json === last.current) return;
      fetch('/api/atas/risk/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json })
        .then((r) => { if (r.ok) { last.current = json; at.current = Date.now(); } })
        .catch(() => {});
    };
    const t = setTimeout(() => send(false), 800);
    if (Date.now() - at.current > 5 * 60e3) send(true); // now and then anyway: the server may have restarted
    return () => clearTimeout(t);
  }, [json, enabled, tick]);
}
