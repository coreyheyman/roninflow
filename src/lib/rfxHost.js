// RoninFlowX native host adapter — auto-applied when syncing standalone RoninFlow into RoninFlowX.
// Controls surface-specific chrome (?rfx=1&surface=journal|backtest|macro|accounts|payouts),
// RoninFlowX's streamlined default dashboard layout, cross-window postMessage routing, and
// instant BroadcastChannel two-way state sync across all open RoninFlow windows.

const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
export const IS_RFX = params?.get('rfx') === '1';
export const RFX_SURFACE = IS_RFX ? (params.get('surface') || 'journal') : null;

// Menu items boxed inside RoninFlowX's Trading Journal window (Connections lives in RoninFlowX's own popup).
export const RFX_JOURNAL_NAV_IDS = new Set([
  'dashboard', 'journal', 'coach', 'diary', 'review', 'strategy', 'risk',
]);

// Standalone native windows in RoninFlowX (pointed to with arrows).
export const RFX_WINDOW_SURFACES = new Set(['backtest', 'macro', 'accounts', 'payouts']);
export const IS_RFX_STANDALONE_WINDOW = IS_RFX && RFX_WINDOW_SURFACES.has(RFX_SURFACE);

// Default RoninFlowX Dashboard layout: top 6 stat chips, Net P&L + Average Trade side-by-side, Month Calendar below.
export const RFX_DEFAULT_DASHBOARD_LAYOUT = [
  { id: 'net', x: 0, y: 0, w: 4, h: 4 },
  { id: 'winRate', x: 4, y: 0, w: 4, h: 4 },
  { id: 'profitFactor', x: 8, y: 0, w: 4, h: 4 },
  { id: 'perfRatio', x: 0, y: 4, w: 4, h: 4 },
  { id: 'romad', x: 4, y: 4, w: 4, h: 4 },
  { id: 'ronin', x: 8, y: 4, w: 4, h: 4 },
  { id: 'netpnl', x: 0, y: 8, w: 8, h: 8 },
  { id: 'avgtrade', x: 8, y: 8, w: 4, h: 8 },
  { id: 'calendar', x: 0, y: 16, w: 12, h: 16 },
];

export const RFX_DASH_KEY = 'rfx:My Dashboard';

export function surfaceForSection(section) {
  if (RFX_WINDOW_SURFACES.has(section)) return section;
  return 'journal';
}

export function defaultHashForSurface(surface) {
  switch (surface) {
    case 'backtest': return '#/backtest';
    case 'macro': return '#/macro';
    case 'accounts': return '#/accounts';
    case 'payouts': return '#/payouts';
    default: return '#/dashboard';
  }
}

export function rfxOpenWindow(surface, route = '') {
  if (!IS_RFX || typeof window === 'undefined' || window.parent === window) return false;
  try {
    window.parent.postMessage({ type: 'rfx:open-surface', surface, route: String(route || '') }, '*');
    return true;
  } catch {
    return false;
  }
}

export function rfxNotifyRiskUpdated() {
  if (!IS_RFX || typeof window === 'undefined' || window.parent === window) return;
  try {
    window.parent.postMessage({ type: 'rfx:risk-updated' }, '*');
  } catch { /* ignore */ }
}

let syncChannel = null;
function getChannel() {
  if (syncChannel || typeof BroadcastChannel === 'undefined') return syncChannel;
  try { syncChannel = new BroadcastChannel('roninflow-sync-v1'); } catch { syncChannel = null; }
  return syncChannel;
}

const CLIENT_ID = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Math.random());

export function rfxBroadcastSave(version) {
  try {
    getChannel()?.postMessage({ type: 'saved', version, from: CLIENT_ID });
  } catch { /* ignore */ }
}

export function rfxOnSync(fn) {
  const ch = getChannel();
  if (!ch) return () => {};
  const on = (e) => {
    if (e?.data?.type === 'saved' && e.data.from !== CLIENT_ID) fn(e.data.version);
  };
  ch.addEventListener('message', on);
  return () => ch.removeEventListener('message', on);
}

// Intercept hash links targeting another standalone RoninFlowX surface so they open/focus that native window.
if (IS_RFX && typeof document !== 'undefined') {
  document.documentElement.classList.add('rfx-embedded', `rfx-surface-${RFX_SURFACE}`);
  if (IS_RFX_STANDALONE_WINDOW) document.documentElement.classList.add('rfx-standalone-surface');

  document.addEventListener('click', (e) => {
    const a = e.target?.closest?.('a[href^="#/"]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    const clean = href.replace(/^#\/?/, '');
    const sec = clean.split('/')[0];
    if (!sec) return;
    if (sec === 'connections') {
      e.preventDefault();
      rfxOpenWindow('connections', clean);
      return;
    }
    const targetSurface = surfaceForSection(sec);
    if (targetSurface !== RFX_SURFACE) {
      e.preventDefault();
      rfxOpenWindow(targetSurface, clean);
    }
  }, true);

  // Allow RoninFlowX parent shell to deep-link an already-open surface to a specific sub-route.
  window.addEventListener('message', (e) => {
    if (e?.data?.type === 'rfx:navigate' && typeof e.data.route === 'string') {
      const r = e.data.route.replace(/^#?\/?/, '');
      if (r) window.location.hash = `#/${r}`;
    }
  });

  // Tell the RoninFlowX window which page is showing, so it can come back to it next time.
  const reportRoute = () => {
    if (window.parent === window) return;
    try {
      window.parent.postMessage({ type: 'rfx:route', route: window.location.hash.replace(/^#?\/?/, '') }, '*');
    } catch { /* ignore */ }
  };
  window.addEventListener('hashchange', reportRoute);
  reportRoute();
}
