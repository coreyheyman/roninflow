import { undoImport, rememberImport } from '../lib/undoImport';
import { versioned } from '../lib/playbookRecord';
import { writeDiary } from '../lib/diaryRecord';
import { dayShotToTrade, moveShot as moveShotOf, shotKey, shotToDay, stampPlan } from '../lib/tradeRecord';
import { payoutStep } from '../lib/accountStats';
import { mergeStates } from '../lib/mergeState';
import { reviewPart, shareTargets, linkedTrades, backfillReviews } from '../lib/linkedTrades';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { initialState } from '../data/seed';
import { DEMO_ACCOUNT, demoTrades } from '../data/demo';
import { uid, computePnl, setCurrency, setDayBasis, setBreakeven, setHomeTimeZone, todayKey } from '../lib/stats';
import { setLanguage } from '../lib/i18n';
import { applyAtasBatch, groupAtasTrades } from '../lib/atasSync';
import { applyTheme, findTheme } from '../lib/themes';
import { applyConnectBatch } from '../lib/connectSync';
import { applyCommissions } from '../lib/commissions';
import { IS_DEMO } from '../lib/demoMode';
import { IS_VIEWER, SNAPSHOT, VIEW_PREFS, shareStateUrl, notifyViewOnly } from '../lib/shareMode';
import { freshShowcase, freshenDemo, stampDemo } from '../data/showcase';
import { IS_RFX, RFX_SURFACE, rfxBroadcastSave, rfxNotifyRiskUpdated, rfxOnSync, rfxOpenWindow, surfaceForSection } from '../lib/rfxHost';

const KEY = IS_DEMO ? 'roninflow-demo-v1' : 'trade-journal-state-v1';
const OLD_KEY = 'iq-journal-state-v1'; // earlier versions
const UNSAVED_KEY = `${KEY}:unsaved`; // a change the tab was closed/reloaded on before it reached the server

const Ctx = createContext(null);

/** Apply one-time migrations and fill in defaults for state from storage or the server. */
function normalize(saved) {
      const base = initialState();
      // one-time: show the new edge-blocker widget on existing dashboards
      const mig = saved.settings?.migrations || [];
      if (saved.settings && !mig.includes('blockers-widget')) {
        saved.settings.dashboardWidgets = [...(saved.settings.dashboardWidgets || []), 'blockers'];
        saved.settings.migrations = [...mig, 'blockers-widget'];
      }
      if (saved.settings && !(saved.settings.migrations || []).includes('trade-widgets')) {
        saved.settings.dashboardWidgets = [...new Set([...(saved.settings.dashboardWidgets || []), 'avgtrade', 'streaks'])];
        saved.settings.migrations = [...(saved.settings.migrations || []), 'trade-widgets'];
      }
      if (saved.settings && !(saved.settings.migrations || []).includes('avgday-widget')) {
        saved.settings.dashboardWidgets = [...new Set([...(saved.settings.dashboardWidgets || []).filter((w) => w !== 'side'), 'avgday'])];
        saved.settings.migrations = [...(saved.settings.migrations || []), 'avgday-widget'];
      }
      // ATAS live fills were read with the wrong time zone: re-read everything the receiver holds once to correct them
      if (saved.settings && !(saved.settings.migrations || []).includes('atas-live-time')) {
        if (saved.settings.sync) saved.settings.sync = { ...saved.settings.sync, cursor: 0 };
        saved.settings.migrations = [...(saved.settings.migrations || []), 'atas-live-time'];
      }
      // scaled entries/exits from ATAS become one trade per position (once, for trades synced before this existed)
      if (saved.settings && !(saved.settings.migrations || []).includes('group-positions')) {
        if (Array.isArray(saved.trades) && saved.settings.sync?.groupPositions !== false) saved.trades = groupAtasTrades(saved.trades, true);
        saved.settings.migrations = [...(saved.settings.migrations || []), 'group-positions'];
      }
      if (saved.settings && !(saved.settings.migrations || []).includes('account-progress')) {
        const w = saved.settings.dashboardWidgets || [];
        if (!w.includes('progress')) { const i = w.indexOf('kpis'); saved.settings.dashboardWidgets = i >= 0 ? [...w.slice(0, i + 1), 'progress', ...w.slice(i + 1)] : ['progress', ...w]; }
        saved.settings.migrations = [...(saved.settings.migrations || []), 'account-progress'];
      }
      // demo: layouts saved by older demos still have Most Traded where the Ronin Score now goes
      if (IS_DEMO && saved.settings && !(saved.settings.migrations || []).includes('demo-ronin-card')) {
        const l = saved.settings.dashLayouts?.['My Dashboard'];
        if (Array.isArray(l) && !l.some((i) => i.id === 'ronin')) {
          saved.settings.dashLayouts = { ...saved.settings.dashLayouts, 'My Dashboard': l.map((i) => (i.id === 'mostTraded' ? { ...i, id: 'ronin' } : i)) };
        }
        saved.settings.migrations = [...(saved.settings.migrations || []), 'demo-ronin-card'];
      }
      // older versions stored a single Anthropic key on the coach settings
      if (saved.settings?.coach && saved.settings.coach.provider === undefined) {
        const c = saved.settings.coach;
        saved.settings.coach = { ...c, provider: c.apiKey ? 'anthropic' : 'local', providers: c.apiKey ? { anthropic: { apiKey: c.apiKey, model: c.model } } : {} };
        delete saved.settings.coach.apiKey;
        delete saved.settings.coach.model;
      }
      // journals from before the first-run setup existed don't need it
      if (saved.settings && saved.settings.setupDone === undefined) saved.settings.setupDone = true;
      // the framework card was removed from the playbook
      if (saved.settings && !(saved.settings.migrations || []).includes('public-defaults')) {
        const pb = { ...(saved.settings.playbook || {}) };
        delete pb.nadro; delete pb.framework;
        saved.settings.playbook = pb;
        saved.settings.migrations = [...(saved.settings.migrations || []), 'public-defaults'];
      }
      return { ...base, ...saved, settings: { ...base.settings, ...saved.settings, coach: { ...base.settings.coach, ...(saved.settings?.coach || {}) }, sync: { ...base.settings.sync, ...(saved.settings?.sync || {}) }, currency: { ...base.settings.currency, ...(saved.settings?.currency || {}) } } };
}

function load() {
  // a shared journal never reads (or writes) this browser's copy — that's the owner's own journal on their device
  if (IS_VIEWER) return SNAPSHOT?.state ? normalize(SNAPSHOT.state) : { ...initialState(), trades: [], accounts: [], settings: { ...initialState().settings, setupDone: true } };
  try {
    const raw = localStorage.getItem(KEY) ?? (IS_DEMO ? null : localStorage.getItem(OLD_KEY));
    if (raw) return IS_DEMO ? stampDemo(normalize(freshenDemo(JSON.parse(raw)))) : normalize(JSON.parse(raw)); // the demo moves its made-up journal up to today
  } catch { /* ignore corrupted storage */ }
  return IS_DEMO ? stampDemo(normalize(freshShowcase())) : initialState();
}

const jsonOf = async (r) => ((r.headers.get('content-type') || '').includes('json') ? r.json() : null);

export function StoreProvider({ children }) {
  const [state, setState] = useState(load);
  const stateRef = useRef(state);
  stateRef.current = state;
  setCurrency(state.settings.currency); // display currency for every formatter rendered below
  setDayBasis(state.settings.dayBasis); // which day a trade counts for
  setBreakeven(state.settings.breakeven); // how close to zero counts as breakeven
  setHomeTimeZone(state.settings.timeZone); // instants → wall-clock time in your time zone
  useEffect(() => { setLanguage(state.settings.language || 'en', state.settings.numberStyle || 'lang'); }, [state.settings.language, state.settings.numberStyle]);

  // ---- server storage (data/journal.json on the PC), shared by every device ----
  // mode: 'checking' | 'server' | 'local' (no server, browser only) | 'waiting' (network device, PC hasn't moved data yet)
  const [storage, setStorage] = useState({ mode: 'checking', savedAt: null, error: null, notice: null });
  const srv = useRef({ mode: 'checking', version: 0, synced: null, lastJson: null, inflight: false, timer: null });
  const saveRef = useRef(null); // the pending save, so a window about to close can send it now
  const applyRemote = useCallback((remote, version) => {
    srv.current.version = version;
    const next = normalize(remote);
    srv.current.synced = next; // don't echo this change back to the server
    srv.current.base = next;   // what the server has: the common ancestor if a save is refused
    srv.current.lastJson = JSON.stringify(next);
    stateRef.current = next;
    setState(next);
  }, []);
  const pull = useCallback(async () => {
    const r = await fetch('/api/data/state', { cache: 'no-store' });
    if (r.status === 401) { window.location.reload(); return; }
    const j = await jsonOf(r);
    // A save or local edit may have started while the snapshot was downloading.
    const current = srv.current;
    if (j?.state && j.version >= current.version && !current.dirty && !current.inflight) applyRemote(j.state, j.version);
  }, [applyRemote]);

  useEffect(() => {
    let dead = false;
    if (IS_VIEWER) { // a shared journal: load the view-only copy, save nothing
      srv.current.mode = 'viewer';
      if (SNAPSHOT) { setStorage((x) => ({ ...x, mode: 'viewer', share: SNAPSHOT.meta || {} })); return () => { dead = true; }; }
      (async () => {
        try {
          const r = await fetch(shareStateUrl(), { cache: 'no-store' });
          const j = await jsonOf(r);
          if (dead) return;
          if (!r.ok || !j?.state) { setStorage((x) => ({ ...x, mode: 'viewer', shareError: j?.error || 'not_found' })); return; }
          const next = normalize(j.state);
          stateRef.current = next;
          setState(next);
          setStorage((x) => ({ ...x, mode: 'viewer', share: j.meta || {} }));
        } catch { if (!dead) setStorage((x) => ({ ...x, mode: 'viewer', shareError: 'offline' })); }
      })();
      return () => { dead = true; };
    }
    if (IS_DEMO) { // the demo has no server: everything stays in this browser
      srv.current.mode = 'local';
      setStorage((x) => ({ ...x, mode: 'local' }));
      return () => { dead = true; };
    }
    (async () => {
      try {
        const r = await fetch('/api/data/state', { cache: 'no-store' });
        if (r.status === 401) { window.location.reload(); return; }
        const j = await jsonOf(r);
        if (!r.ok || !j) throw new Error('no server');
        if (dead) return;
        if (j.state) {
          applyRemote(j.state, j.version);
          srv.current.mode = 'server';
          setStorage((x) => ({ ...x, mode: 'server' }));
          // the page was closed or reloaded just after a change: if nothing else has saved since, save it now
          let unsaved = null;
          try { unsaved = JSON.parse(localStorage.getItem(UNSAVED_KEY)); localStorage.removeItem(UNSAVED_KEY); } catch { /* none */ }
          if (unsaved?.state && unsaved.v === j.version) { const next = normalize(unsaved.state); stateRef.current = next; setState(next); }
        } else {
          // First run with the server: move this browser's journal into data/journal.json (PC only).
          const put = await fetch('/api/data/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: stateRef.current, baseVersion: 0 }) });
          const pj = await jsonOf(put);
          if (put.ok) {
            srv.current.version = pj.version;
            srv.current.mode = 'server';
            setStorage((x) => ({ ...x, mode: 'server', savedAt: new Date().toISOString(), notice: 'migrated' }));
          } else {
            srv.current.mode = 'waiting';
            setStorage((x) => ({ ...x, mode: 'waiting', error: pj?.error }));
          }
        }
      } catch {
        srv.current.mode = 'local';
        setStorage((x) => ({ ...x, mode: 'local' }));
      }
    })();
    return () => { dead = true; };
  }, [applyRemote]);

  // save: browser cache always; server (debounced) when connected
  useEffect(() => {
    if (IS_VIEWER) return undefined; // a shared journal is never stored anywhere
    const id = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* quota */ }
    }, 150);
    const s0 = srv.current;
    if (state === s0.synced) return () => clearTimeout(id);
    if (s0.mode !== 'server') return () => clearTimeout(id);
    clearTimeout(s0.timer);
    s0.dirty = true;
    s0.timer = setTimeout(saveRef.current = async function save() {
      if (s0.inflight) { s0.timer = setTimeout(save, 300); return; }
      const snap = stateRef.current;
      const json = JSON.stringify(snap);
      s0.dirty = false;
      if (json === s0.lastJson) return; // nothing actually changed
      s0.inflight = true;
      try {
        const r = await fetch('/api/data/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: `{"state":${json},"baseVersion":${s0.version}}` });
        const j = await jsonOf(r);
        if (r.ok) {
          s0.version = j.version; s0.lastJson = json; s0.base = snap; rfxBroadcastSave(j.version); rfxNotifyRiskUpdated(); setStorage((x) => ({ ...x, savedAt: new Date().toISOString(), error: null }));
          if (j.rewritten) pull(); // the server moved new screenshots into files: take the copy with the links
        }
        else if (r.status === 409) {
          // another window saved first (the chart's trade review, a second tab, ATAS sync in another window): keep both —
          // your changes laid over the newer copy, then saved again — instead of throwing yours away
          const base = s0.base;
          const rr = await fetch('/api/data/state', { cache: 'no-store' });
          const remote = await jsonOf(rr);
          if (remote?.state) {
            applyRemote(remote.state, remote.version);
            if (base) {
              const clashes = [];
              const merged = normalize(mergeStates(base, snap, srv.current.base, clashes));
              if (clashes.length) setStorage((x) => ({ ...x, clashes: [...clashes.map((c) => ({ ...c, at: new Date().toISOString() })), ...(x.clashes || [])].slice(0, 20) }));
              if (JSON.stringify(merged) !== srv.current.lastJson) { stateRef.current = merged; setState(merged); }
            }
          }
        }
        else if (r.status === 401) window.location.reload();
        else { s0.dirty = true; setStorage((x) => ({ ...x, error: j?.error || `Save failed (${r.status})` })); }
      } catch {
        s0.dirty = true;
        setStorage((x) => ({ ...x, error: 'Journal server not reachable — changes are kept in this browser and saved when it reconnects.' }));
      } finally {
        s0.inflight = false;
      }
    }, 700);
    return () => clearTimeout(id);
  }, [state, pull, applyRemote]);

  /**
   * Save now and wait for it — for windows about to close (the chart's trade review): the usual 0.7 s wait would be cut
   * off, and a big journal is too large for the browser's send-on-close.
   */
  const saveNow = useCallback(async () => {
    const s0 = srv.current;
    if (s0.mode !== 'server') return;
    for (let round = 0; round < 3; round++) {
      await new Promise((r) => setTimeout(r, 40)); // let the last change render into stateRef
      for (let i = 0; i < 60 && s0.inflight; i++) await new Promise((r) => setTimeout(r, 100));
      if (JSON.stringify(stateRef.current) === s0.lastJson) return true;
      clearTimeout(s0.timer);
      await saveRef.current?.();
    }
    return JSON.stringify(stateRef.current) === s0.lastJson;
  }, []);
  useEffect(() => { window.__rfSaveNow = saveNow; return () => { if (window.__rfSaveNow === saveNow) delete window.__rfSaveNow; }; }, [saveNow]);

  // closing or reloading the tab within a moment of a change: send that save straight away
  useEffect(() => {
    const flush = () => {
      const s0 = srv.current;
      if (s0.mode !== 'server' || !s0.dirty || s0.inflight) return;
      const json = JSON.stringify(stateRef.current);
      if (json === s0.lastJson) return;
      clearTimeout(s0.timer);
      s0.dirty = false;
      const body = `{"state":${json},"baseVersion":${s0.version}}`;
      try { localStorage.setItem(UNSAVED_KEY, `{"v":${s0.version},"state":${json}}`); } catch { /* quota */ }
      // keepalive lets the request outlive the page, but browsers cap it at 64 KB
      try { fetch('/api/data/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body, keepalive: body.length < 60000 }).catch(() => {}); } catch { /* page is going away */ }
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  // pick up changes made on another device
  useEffect(() => {
    const check = async () => {
      const s0 = srv.current;
      if (s0.mode !== 'server' || s0.inflight || document.hidden) return;
      try {
        const r = await fetch('/api/data/version', { cache: 'no-store' });
        if (r.status === 401) { window.location.reload(); return; }
        const j = await jsonOf(r);
        if (!j) return;
        if (s0.dirty) { // retry a save that failed while offline
          setState((x) => ({ ...x }));
          return;
        }
        if (j.version > s0.version) await pull();
        setStorage((x) => (x.error ? { ...x, error: null } : x));
      } catch { /* offline for a moment */ }
    };
    const id = setInterval(check, 1500); // quick enough that a review saved from the chart window shows up here almost at once
    const offSync = rfxOnSync(() => { check(); });
    const onVis = () => !document.hidden && check();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', onVis);
    return () => { clearInterval(id); offSync(); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', onVis); };
  }, [pull]);

  // commissions for closed trades that came without one, from each account's setting (lib/commissions.js); once the
  // journal has loaded, so the server's copy is the one it works on
  useEffect(() => {
    if (IS_VIEWER || storage.mode === 'checking') return;
    setState((s) => applyCommissions(s));
  }, [state.trades, state.accounts, storage.mode]);

  useEffect(() => {
    if (window.__themePreview) return; // the theme editor is showing an unsaved draft
    applyTheme(findTheme(state.settings));
  }, [state.settings.theme, state.settings.themeId, state.settings.customThemes]);

  // a shared journal is read-only: every change is refused (and the page says so once)
  const update = useCallback((fn) => { if (IS_VIEWER) { notifyViewOnly(); return; } setState((s) => fn(s)); }, []);

  const actions = useMemo(() => {
    const patchList = (key, id, patch) =>
      update((s) => ({ ...s, [key]: s[key].map((x) => (x.id === id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) }));
    return {
      update,
      /** Merge trades pushed by the ATAS add-on; returns counts. */
      syncAtas: (dtos) => {
        if (IS_VIEWER) return applyAtasBatch(stateRef.current, []); // never in a shared journal
        const res = applyAtasBatch(stateRef.current, dtos);
        stateRef.current = res.next;
        setState(res.next);
        return res;
      },
      /** Merge trades from the connector inbox (add-ons / webhooks); returns counts. */
      syncConnect: (records, cursor, balances) => {
        if (IS_VIEWER) return applyConnectBatch(stateRef.current, [], cursor, balances);
        const res = applyConnectBatch(stateRef.current, records, cursor, balances);
        const base = stateRef.current;
        stateRef.current = res.next;
        // apply on top of whatever is current (another sync may have queued an update this tick)
        setState((s) => (s === base ? res.next : applyConnectBatch(s, records, cursor, balances).next));
        return res;
      },
      /** Combine (or split back) ATAS executions into one trade per position. */
      setPositionGrouping: (on) => update((s) => ({ ...s, trades: groupAtasTrades(s.trades, on), settings: { ...s.settings, sync: { ...s.settings.sync, groupPositions: on } } })),
      setSync: (patch) => update((s) => ({ ...s, settings: { ...s.settings, sync: { ...s.settings.sync, ...(typeof patch === 'function' ? patch(s.settings.sync) : patch) } } })),
      // in a shared journal, how things are shown (account picked, chart style…) can change for the viewer, unsaved
      setSetting: (k, v) => (IS_VIEWER && VIEW_PREFS.has(k) ? setState : update)((s) => ({ ...s, ...(k === 'dayBasis' || k === 'breakeven' ? { trades: [...s.trades] } : {}), settings: { ...s.settings, [k]: typeof v === 'function' ? v(s.settings[k]) : v } })), // a new list, so every statistic is worked out again
      // trades
      addTrade: (t) => {
        const trade = { id: uid('t'), tags: [], notes: '', rating: 0, reviewed: false, screenshots: [], strategyId: null, ...t };
        if (trade.pnl === undefined || trade.pnl === '' || trade.pnl === null) trade.pnl = computePnl(trade);
        trade.pnl = Number(trade.pnl);
        update((s) => ({ ...s, trades: [trade, ...s.trades] }));
        return trade;
      },
      addTrades: (list) => update((s) => ({ ...s, trades: [...list.map((t) => ({ id: uid('t'), tags: [], notes: '', rating: 0, reviewed: false, screenshots: [], strategyId: null, ...t })), ...s.trades] })),
      // review edits (notes, tags, rating…) are mirrored onto the same trade on other accounts when sharing is on
      updateTrade: (id, patch) => update((s) => {
        const src = s.trades.find((x) => x.id === id);
        if (!src) return s;
        const p = stampPlan(src, typeof patch === 'function' ? patch(src) : patch);
        const share = reviewPart(p);
        const targets = Object.keys(share).length ? shareTargets(s.settings.reviewSync, s.accounts, src.accountId) : [];
        const copies = new Set(linkedTrades(src, s.trades, targets).map((x) => x.id));
        return { ...s, trades: s.trades.map((x) => (x.id === id ? { ...x, ...p } : copies.has(x.id) ? { ...x, ...share } : x)) };
      }),
      /** Copy existing reviews onto linked trades (fills gaps only, never overwrites). */
      backfillReviews: () => update((s) => { const r = backfillReviews(s.trades, s.accounts, s.settings.reviewSync); return r.changed ? { ...s, trades: r.trades } : s; }),
      /** Atomic import: create accounts, optionally clear a date range per account, add trades. */
      importBatch: ({ newAccounts = [], trades = [], removeIds = [], matched = [], ranges = [], note }) =>
        update((s) => {
          const rm = new Set(removeIds);
          const kept = s.trades.filter((t) => !rm.has(t.id));
          const taken = s.trades.filter((t) => rm.has(t.id));
          const added = trades.map((t) => ({ id: uid('t'), tags: [], notes: '', rating: 0, reviewed: false, screenshots: [], strategyId: null, ...t }));
          const notif = note ? [{ id: uid('n'), title: note.title, body: note.body, date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19), read: false, link: '#/journal/inbox' }] : [];
          // an import that changed nothing leaves the list as it is
          const log = added.length || taken.length ? { lastImport: null, imports: rememberImport(s, { id: uid('im'), at: new Date().toISOString(), title: note?.title || 'Import', added: added.map((t) => t.id), replaced: taken, matched, ranges, accounts: newAccounts.map((a) => a.id) }) } : {};
          return { ...s, ...log, accounts: [...s.accounts, ...newAccounts], trades: [...added, ...kept], notifications: [...notif, ...s.notifications] };
        }),
      undoImport: (id) => update((s) => undoImport(s, id)),
      deleteTrades: (ids) => update((s) => ({ ...s, trades: s.trades.filter((t) => !ids.includes(t.id)) })),
      addTag: (tag) => update((s) => (s.tags.includes(tag) ? s : { ...s, tags: [...s.tags, tag] })),
      /** Replace your tag list or edge-blocker list; `renames` ({ old: new }) carry over onto past trades. */
      setLabelList: (kind, items, renames = {}) => update((s) => {
        const field = kind === 'blockers' ? 'blockers' : 'tags';
        const ren = Object.entries(renames).filter(([a, b]) => a && b && a !== b);
        const trades = ren.length ? s.trades.map((t) => {
          const l = t[field];
          if (!Array.isArray(l) || !l.some((x) => renames[x])) return t;
          return { ...t, [field]: [...new Set(l.map((x) => renames[x] || x))] };
        }) : s.trades;
        if (field === 'tags') return { ...s, tags: items, trades };
        return { ...s, trades, settings: { ...s.settings, playbook: { ...(s.settings.playbook || {}), blockers: items } } };
      }),
      // accounts
      addAccount: (a) => update((s) => ({ ...s, accounts: [...s.accounts, { id: a.name, autoSync: false, status: 'Active', createdAt: new Date().toISOString().slice(0, 10), ...a }] })),
      updateAccount: (id, patch) => patchList('accounts', id, patch),
      deleteAccount: (id) => update((s) => ({ ...s, accounts: s.accounts.filter((a) => a.id !== id), trades: s.trades.filter((t) => t.accountId !== id) })),
      // payouts
      addPayout: (p) => update((s) => ({ ...s, payouts: [{ id: uid('p'), status: 'Paid', ...p }, ...(s.payouts || [])] })),
      /** Move a payout to Pending, Paid or Rejected, dating the step. */
      setPayoutStatus: (id, status) => update((s) => ({ ...s, payouts: (s.payouts || []).map((x) => (x.id === id ? { ...x, ...payoutStep(x, status, todayKey()) } : x)) })),
      updatePayout: (id, patch) => update((s) => ({ ...s, payouts: (s.payouts || []).map((x) => (x.id === id ? { ...x, ...patch } : x)) })),
      deletePayout: (id) => update((s) => ({ ...s, payouts: (s.payouts || []).filter((x) => x.id !== id) })),
      // strategies
      saveStrategy: (st) =>
        update((s) => {
          const exists = s.strategies.some((x) => x.id === st.id);
          const item = { ...versioned(s.strategies.find((x) => x.id === st.id), st), updatedAt: new Date().toISOString() };
          return { ...s, strategies: exists ? s.strategies.map((x) => (x.id === st.id ? item : x)) : [...s.strategies, { ...item, id: uid('st'), createdAt: item.updatedAt }] };
        }),
      deleteStrategy: (id) => update((s) => ({ ...s, strategies: s.strategies.filter((x) => x.id !== id), trades: s.trades.map((t) => (t.strategyId === id ? { ...t, strategyId: null } : t)) })),
      // diary
      saveDiary: (date, patch) => update((s) => ({ ...s, diary: { ...s.diary, [date]: writeDiary(s.diary[date], patch) } })),
      /** File a screenshot on another trade, without copying it. */
      moveShot: (fromId, toId, shot) => update((s) => ({ ...s, trades: moveShotOf(s.trades, fromId, toId, shotKey(shot)) })),
      /** Between a trade and a diary day, with its drawings and the time it was taken. */
      moveShotToDay: (tradeId, shot, day) => update((s) => shotToDay(s, tradeId, shot, day)),
      moveDayShot: (day, imageId, tradeId) => update((s) => dayShotToTrade(s, day, imageId, tradeId)),
      // periodic reviews (weekly / monthly / quarterly / yearly), keyed "weekly:2026-11-02"
      saveCoachReview: (key, val) => update((s) => ({ ...s, coachReviews: { ...(s.coachReviews || {}), [key]: val } })),
      saveReview: (key, patch) => update((s) => {
        const cur = s.reviews?.[key] || { answers: {} };
        const next = typeof patch === 'function' ? patch(cur) : { ...cur, ...patch };
        return { ...s, reviews: { ...(s.reviews || {}), [key]: { ...next, updatedAt: new Date().toISOString() } } };
      }),
      // notebook
      setNotebook: (fn) => update((s) => ({ ...s, notebook: fn(s.notebook) })),
      setBacktests: (fn) => update((s) => ({ ...s, backtests: fn(s.backtests || []) })),
      setAutoStrategies: (fn) => update((s) => ({ ...s, autoStrategies: fn(s.autoStrategies || []) })),
      // coach
      setChats: (fn) => update((s) => ({ ...s, chats: fn(s.chats) })),
      setTemplates: (fn) => update((s) => ({ ...s, templates: fn(s.templates) })),
      // notifications
      markAllRead: () => update((s) => ({ ...s, notifications: s.notifications.map((n) => ({ ...n, read: true })) })),
      markRead: (id) => patchList('notifications', id, { read: true }),
      clearNotifications: () => update((s) => ({ ...s, notifications: [] })),
      resetAll: () => (IS_VIEWER ? notifyViewOnly() : setState(initialState())),
      resetDemo: () => (IS_VIEWER ? notifyViewOnly() : setState(stampDemo(normalize(freshShowcase())))),
      loadDemo: () => update((s) => ({
        ...s,
        accounts: [...s.accounts.filter((a) => a.id !== DEMO_ACCOUNT.id), { ...DEMO_ACCOUNT, createdAt: new Date(Date.now() - 70 * 86400e3).toISOString().slice(0, 10) }],
        trades: [...s.trades.filter((t) => !t.demo), ...demoTrades()],
      })),
      removeDemo: () => update((s) => ({
        ...s,
        accounts: s.accounts.filter((a) => !a.demo),
        trades: s.trades.filter((t) => !t.demo),
        settings: { ...s.settings, account: s.settings.account === DEMO_ACCOUNT.id ? 'all' : s.settings.account },
      })),
      importState: (obj) => (IS_VIEWER ? notifyViewOnly() : setState({ ...initialState(), ...obj })),
    };
  }, [update]);

  const value = useMemo(() => ({ state, storage, saveNow, dismissStorageNotice: () => setStorage((x) => ({ ...x, notice: null })), ...actions }), [state, storage, actions, saveNow]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useStore = () => useContext(Ctx);

/** Trades for the globally-selected account ("all" = every account). */
export function useAccountTrades(accountId) {
  const { state } = useStore();
  const id = accountId ?? state.settings.account;
  const hidden = useMemo(() => (state.settings.hideBreached ? new Set(state.accounts.filter((a) => a.status === 'Breached').map((a) => a.id)) : null), [state.settings.hideBreached, state.accounts]);
  // "All accounts" leaves out breached accounts while "Hide breached accounts" is on
  return useMemo(() => (id === 'all' ? (hidden?.size ? state.trades.filter((t) => !hidden.has(t.accountId)) : state.trades) : state.trades.filter((t) => t.accountId === id)), [state.trades, id, hidden]);
}

// ---------- hash router ----------
export function useRoute() {
  const get = () => (window.location.hash.replace(/^#\/?/, '') || 'dashboard').split('?')[0];
  const [route, setRoute] = useState(get);
  useEffect(() => {
    const on = () => setRoute(get());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route.split('/');
}
export const navigate = (path) => {
  const clean = String(path || '').replace(/^#?\/?/, '');
  if (IS_RFX) {
    const sec = clean.split('/')[0];
    if (sec === 'connections') { rfxOpenWindow('connections', clean); return; }
    const target = surfaceForSection(sec);
    if (sec && target !== RFX_SURFACE) { rfxOpenWindow(target, clean); return; }
  }
  window.location.hash = '#/' + clean;
};
