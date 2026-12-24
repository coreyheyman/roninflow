// Local receiver for the "RoninFlow Sync" ATAS add-on.
// Runs inside the Vite dev/preview server (see vite.config.js) and stores everything in
// data/atas-sync/atas.json so trades are kept even while the browser tab is closed.
//
//   POST /api/atas/trades     { trades: [...], snapshot?: bool }   ← from ATAS
//   POST /api/atas/heartbeat  { version, accounts, trades }         ← from ATAS
//   GET  /api/atas/changes?since=<seq>                             ← from the app
//   GET  /api/atas/status
//   POST /api/atas/orders     { events: [...] }                   ← from ATAS: working orders placed / moved / filled / cancelled
//   GET  /api/atas/orders?from=&to=&account=&symbol=               ← from the app (chart replays, trade plans)
import fs from 'node:fs';
import path from 'node:path';

/** What can have changed an order (desktop/roninflow/orders.cjs). */
const CAUSES = new Set(['you', 'copy', 'rules', 'journal', 'pair', 'outside']);

export function createAtasHandler(dir = path.resolve('data', 'atas-sync')) {
  const file = path.join(dir, 'atas.json');
  let db = { seq: 0, trades: {}, heartbeat: null, received: 0 };
  try { db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* first run */ }

  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file + '.tmp', JSON.stringify(db));
        fs.renameSync(file + '.tmp', file);
      } catch (e) { console.error('[atas-sync] could not save', e.message); }
    }, 300);
  };

  const send = (res, code, obj) => {
    res.statusCode = code;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(JSON.stringify(obj));
  };
  const body = (req) => new Promise((resolve, reject) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { s += c; if (s.length > 50e6) req.destroy(); });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
  // ---- your working orders over time, a file per (UTC) day: data/atas-sync/orders/YYYY-MM-DD.json ----
  const ordersDir = path.join(dir, 'orders');
  const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);
  const days = new Map(); // day → { events, keys: Set, dirty }
  const loadDay = (day) => {
    if (days.has(day)) return days.get(day);
    let events = [];
    try { events = JSON.parse(fs.readFileSync(path.join(ordersDir, `${day}.json`), 'utf8')); } catch { /* none yet */ }
    const d = { events, last: new Map(), dirty: false };
    for (const e of [...events].sort((a, b) => a.t - b.t)) d.last.set(e.id, e);
    days.set(day, d);
    if (days.size > 40) { for (const [k, v] of days) if (!v.dirty && k !== day) { days.delete(k); break; } }
    return d;
  };
  // The same change can arrive twice (the add-on on several charts, or the order history sent again): kept once. An
  // order moved back to an earlier price is a new change, so only a repeat of the state it is already in is dropped.
  const isRepeat = (d, ev) => {
    const last = d.last.get(ev.id);
    if (!last) return false;
    if (ev.t >= last.t) return evKey(last) === evKey(ev);
    let before = null;
    for (const e of d.events) if (e.id === ev.id) {
      if (evKey(e) === evKey(ev) && Math.abs(e.t - ev.t) <= 2000) return true;
      if (e.t <= ev.t && (!before || e.t >= before.t)) before = e;
    }
    return !!before && evKey(before) === evKey(ev);
  };
  function evKey(e) { return [e.id, e.state, e.status, e.price, e.trigger, e.qty, e.unfilled].join('|'); }
  let ordersTimer = null;
  const saveOrders = () => {
    clearTimeout(ordersTimer);
    ordersTimer = setTimeout(() => {
      try {
        fs.mkdirSync(ordersDir, { recursive: true });
        for (const [day, d] of days) {
          if (!d.dirty) continue;
          const f = path.join(ordersDir, `${day}.json`);
          fs.writeFileSync(f + '.tmp', JSON.stringify(d.events));
          fs.renameSync(f + '.tmp', f);
          d.dirty = false;
        }
      } catch (e) { console.error('[atas-sync] could not save orders', e.message); }
    }, 500);
  };
  const rootOf = (s) => { const u = String(s || '').toUpperCase().split(/[\s.@:]/)[0]; const m = /^([A-Z0-9]{1,5}?)([FGHJKMNQUVXZ])(\d{1,4})$/.exec(u); return m ? m[1] : u; };

  const same = (a, b) => ['account', 'security', 'openTime', 'closeTime', 'openPrice', 'closePrice', 'openVolume', 'pnl', 'commission', 'comment'].every((k) => String(a[k] ?? '') === String(b[k] ?? ''));

  /** Recorded order changes between two times, and the first day any were recorded. */
  const ordersBetween = (from, to) => {
    const out = new Map();
    for (let t = from; t <= to + 86400e3; t += 86400e3) for (const e of loadDay(dayOf(t)).events) if (e.t >= from && e.t <= to) out.set(evKey(e) + '|' + e.t, e);
    let since = null;
    try { const files = fs.readdirSync(ordersDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); if (files.length) since = Date.parse(`${files[0].slice(0, 10)}T00:00:00Z`); } catch { /* none yet */ }
    return { events: [...out.values()].sort((a, b) => a.t - b.t), since };
  };

  const handler = async function atasHandler(req, res, next) {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname.replace(/^\/api\/atas/, '').replace(/\/$/, '') || '/';
    try {
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return send(res, 204, {});
      }
      if (req.method === 'POST' && route === '/trades') {
        const b = await body(req);
        let added = 0, updated = 0;
        for (const t of b.trades || []) {
          if (t == null || t.id === undefined || t.id === null) continue;
          const id = String(t.id);
          const prev = db.trades[id];
          if (prev && same(prev, t)) continue;
          db.trades[id] = { ...t, id, seq: ++db.seq, receivedAt: new Date().toISOString() };
          prev ? updated++ : added++;
        }
        db.received += (b.trades || []).length;
        db.lastPost = new Date().toISOString();
        if (added || updated) save();
        if (added || updated) console.log(`[atas-sync] +${added} new, ${updated} updated (${Object.keys(db.trades).length} stored)`);
        return send(res, 200, { ok: true, added, updated, stored: Object.keys(db.trades).length });
      }
      if (req.method === 'POST' && route === '/orders') {
        const b = await body(req);
        let added = 0;
        for (const e of b.events || []) {
          if (!e || e.id == null || !Number.isFinite(Number(e.t))) continue;
          const ev = { id: String(e.id), t: Number(e.t), account: String(e.account || '').trim(), symbol: String(e.symbol || ''), side: e.side === 'buy' ? 'buy' : 'sell', type: String(e.type || ''), state: String(e.state || ''), status: String(e.status || ''), price: Number(e.price) || 0, trigger: Number(e.trigger) || 0, qty: Number(e.qty) || 0, unfilled: Number(e.unfilled) || 0, ...(CAUSES.has(e.by) ? { by: e.by } : {}) };
          const d = loadDay(dayOf(ev.t));
          if (isRepeat(d, ev)) continue;
          if (!(d.last.get(ev.id)?.t > ev.t)) d.last.set(ev.id, ev);
          d.events.push(ev); d.dirty = true; added++;
        }
        if (added) saveOrders();
        return send(res, 200, { ok: true, added });
      }
      if (req.method === 'GET' && route === '/orders') {
        const from = Number(url.searchParams.get('from')), to = Number(url.searchParams.get('to'));
        if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to - from > 8 * 86400e3) return send(res, 400, { error: 'from and to (ms), up to 8 days apart' });
        const account = url.searchParams.get('account') || '';
        const symbol = (url.searchParams.get('symbol') || '').toUpperCase();
        // from 12 hours earlier, so an order placed before the window but still working when it opens is included
        const out = [];
        for (let ms = from - 12 * 3600e3; ms <= to + 86400e3; ms += 86400e3) {
          for (const e of loadDay(dayOf(ms)).events) {
            if (e.t < from - 12 * 3600e3 || e.t > to) continue;
            if (account && e.account !== account) continue;
            if (symbol && rootOf(e.symbol) !== symbol) continue;
            out.push(e);
          }
        }
        const seen = new Set();
        const events = out.filter((e) => { const k = evKey(e) + '|' + e.t; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.t - b.t);
        // the first day orders were recorded: trades before it have no order history to look at
        let since = null;
        try { const files = fs.readdirSync(ordersDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort(); if (files.length) since = Date.parse(`${files[0].slice(0, 10)}T00:00:00Z`); } catch { /* none yet */ }
        for (const [day, d] of days) if (d.events.length) { const ms = Date.parse(`${day}T00:00:00Z`); if (since == null || ms < since) since = ms; }
        return send(res, 200, { events, since });
      }
      if (req.method === 'POST' && route === '/heartbeat') {
        const b = await body(req);
        db.heartbeat = { ...b, at: new Date().toISOString() };
        save();
        return send(res, 200, { ok: true });
      }
      if (req.method === 'GET' && route === '/changes') {
        const asked = Number(url.searchParams.get('since') || 0);
        const since = asked > db.seq ? 0 : asked; // receiver was reset → start over
        const trades = Object.values(db.trades).filter((t) => t.seq > since).sort((a, b) => a.seq - b.seq).slice(0, 2000);
        return send(res, 200, { seq: trades.length ? trades[trades.length - 1].seq : since, reset: asked > db.seq, latest: db.seq, more: trades.length === 2000, trades, heartbeat: db.heartbeat, serverTime: new Date().toISOString() });
      }
      if (req.method === 'GET' && route === '/status') {
        return send(res, 200, { ok: true, stored: Object.keys(db.trades).length, seq: db.seq, heartbeat: db.heartbeat, lastPost: db.lastPost || null, serverTime: new Date().toISOString() });
      }
      if (req.method === 'POST' && route === '/reset') {
        db = { seq: 0, trades: {}, heartbeat: db.heartbeat, received: 0 };
        save();
        return send(res, 200, { ok: true });
      }
      return next ? next() : send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  };
  handler.ordersBetween = ordersBetween;
  return handler;
}

/** Vite plugin: mounts the receiver on the dev and preview servers. */
export default function atasSync() {
  // Must not return anything: Vite treats a returned function as a post-middleware hook and calls it.
  const handler = createAtasHandler();
  const mount = (server) => { server.middlewares.use('/api/atas', handler); };
  return { name: 'iq-atas-sync', configureServer: mount, configurePreviewServer: mount };
}
