// Files the screenshots the journal server picked up from your screenshot folder (shots.js): each goes on the trade
// that was open when it was taken (or had just closed), otherwise on that day's diary. Runs while the app is open;
// pictures taken while it was closed are filed the next time it opens.
import { useEffect, useRef } from 'react';
import { useStore } from '../store/store';
import { useToast } from '../components/ui';
import { matchShot, pickTrade } from './shotMatch';
import { shotDoubt, shotKey } from './tradeRecord';
import { chartCaption, guessSymbol, nameSymbol, retimeCaption } from './chartLabel';
import { IS_VIEWER } from './shareMode';
import { IS_DEMO } from './demoMode';
import { fmtDate, fmtTime12 } from './stats';

const CLIENT = `c${Math.random().toString(36).slice(2, 10)}`;
const POLL = 12e3;
const BATCH = 10; // pictures per step: a big folder is filed in steps, each claimed and acknowledged on its own
const post = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).catch(() => null);

export function useShotInbox() {
  const store = useStore();
  const ref = useRef(store);
  ref.current = store;
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  // pictures already filed without a caption: name them from their file names, once the journal has loaded
  const named = useRef(false);
  useEffect(() => {
    const { state, saveDiary, storage } = store;
    if (named.current || IS_VIEWER || IS_DEMO || !state?.diary || storage?.mode === 'checking') return;
    named.current = true;
    const tf = state.settings.coach?.captionTf === undefined ? 'auto' : state.settings.coach.captionTf;
    for (const [day, d] of Object.entries(state.diary)) {
      const imgs = d?.images || [];
      if (!imgs.some((x) => x.auto && !x.caption && nameSymbol(x.name))) continue;
      saveDiary(day, { images: imgs.map((x) => (x.auto && !x.caption && nameSymbol(x.name) ? { ...x, caption: retimeCaption(nameSymbol(x.name), tf === 'auto' ? '' : tf) } : x)) });
    }
  }, [store]);

  useEffect(() => {
    if (IS_VIEWER || IS_DEMO) return undefined;
    let busy = false, alive = true, off = false;
    const run = async () => {
      if (busy || off || document.hidden) return;
      busy = true;
      try {
        const r = await fetch(`/api/shots/inbox?client=${CLIENT}&limit=${BATCH}`, { cache: 'no-store' });
        if (r.status === 404 || r.status === 403) { off = true; return; } // an older server, or the home-server copy
        const j = r.ok ? await r.json() : null;
        const items = (j?.items || []).slice().sort((a, b) => a.takenAt - b.takenAt);
        if (!items.length) return;
        const after = Number(j.after) >= 0 ? Number(j.after) : 10;
        const done = [], wait = [], said = [];
        for (const it of items) {
          if (!alive) break;
          const { state, updateTrade, saveDiary, setSetting } = ref.current;
          const m = j.daysOnly ? matchShot(it.takenAt, [], {}) : matchShot(it.takenAt, state.trades, { after }); // daily screenshots → the day
          // nothing yet: the trade may still be open (platforms send it when it closes) — look again later
          if (!j.daysOnly && m.kind === 'day' && Date.now() - it.takenAt < (after + 10) * 60e3) { wait.push(it.id); continue; }
          const coach = state.settings.coach;
          const onRequest = () => setSetting('coach', (c) => ({ ...c, requestsUsed: c.requestsUsed + 1 }));
          // the picture itself is only fetched when the AI reads its header
          const getFile = async () => {
            const res = await fetch(`/api/data/images/${it.id}`, { cache: 'no-store' });
            if (!res.ok) throw new Error('missing');
            const blob = await res.blob();
            return new File([blob], it.name || 'screenshot.png', { type: blob.type || 'image/png' });
          };
          if (m.kind === 'trade') {
            // several markets open at once: the file's name or the AI says which (otherwise the nearest trade)
            const symbols = [...new Set(m.trades.map((t) => t.symbol))];
            let caption = '';
            if (symbols.length > 1) {
              const guess = guessSymbol(it.name, it.takenAt, m.trades);
              try { caption = await chartCaption(nameSymbol(it.name) ? null : await getFile(), { coach, daySymbols: [], onRequest, guess, named: nameSymbol(it.name) }); } catch { caption = guess; }
            }
            const t0 = pickTrade(m, caption);
            const t = ref.current.state.trades.find((x) => x.id === t0.id) || t0;
            // a link to the picture the server already copied — not the picture itself inside the journal
            const link = `/api/data/images/${it.id}`;
            // a picture already filed anywhere stays where it is, even if you moved it yourself
            if (!ref.current.state.trades.some((x) => (x.screenshots || []).some((y) => shotKey(y) === it.id))) updateTrade(t.id, (x) => ({ screenshots: [...(x.screenshots || []), link], shotInfo: { ...(x.shotInfo || {}), [it.id]: { name: it.name, at: it.takenAt, auto: true, doubt: shotDoubt(m, t, caption) } } }));
            said.push(`${t.symbol} ${t.direction} ${fmtTime12(t.entry)}`);
          } else {
            const dayTrades = state.trades.filter((t) => String(t.entry).slice(0, 10) === m.day);
            const guess = guessSymbol(it.name, it.takenAt, dayTrades);
            let caption = '';
            const named = nameSymbol(it.name);
            try { caption = await chartCaption(named ? null : await getFile(), { coach, daySymbols: dayTrades.map((t) => t.symbol), onRequest, guess, named }); } catch { caption = guess; }
            const cur = ref.current.state.diary?.[m.day]?.images || [];
            if (!cur.some((x) => x.id === it.id)) saveDiary(m.day, { images: [...cur, { id: it.id, name: it.name, size: it.size, addedAt: new Date().toISOString(), caption, auto: true }] });
            said.push(`${fmtDate(m.day)} diary`);
          }
          done.push(it.id);
        }
        if (done.length) await post('/api/shots/ack', { ids: done });
        if (wait.length) await post('/api/shots/release', { ids: wait });
        if (Number(j.more) > 0 && alive) setTimeout(() => run(), 400); // more waiting: the next step straight away
        if (said.length) toastRef.current(said.length === 1 ? `Screenshot added to ${said[0]}` : `${said.length} screenshots filed (${[...new Set(said)].slice(0, 3).join(', ')}${new Set(said).size > 3 ? '…' : ''})`);
      } catch { /* server not reachable — next time */ } finally { busy = false; }
    };
    run();
    const id = setInterval(run, POLL);
    const vis = () => { if (!document.hidden) run(); };
    document.addEventListener('visibilitychange', vis);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, []);
}
