// Risk enforcement for the ATAS add-on (Journal Sync → "Enforce RoninFlow risk rules").
// The app works out each account's rules (its risk tier's daily loss limit, the trailing drawdown, trading windows,
// trade counts…) and posts them here whenever they change; the add-on in ATAS reads them every few seconds and posts
// back what it sees and does, which the app shows under Settings → Risk enforcement.
//
//   POST /api/atas/risk/rules   { tz, accounts: [...] }       ← from the app
//   GET  /api/atas/risk/rules                                  ← from the add-on: the rules + whether each account is
//                                                                 inside its trading window right now
//   POST /api/atas/risk/status  { version, accounts, ... }     ← from the add-on
//   GET  /api/atas/risk/status                                 ← from the app
//   POST /api/atas/risk/lock    { accounts: [...], flatten }   ← from the HUD: block these accounts for the rest of the day
//   POST /api/atas/risk/unlock  { accounts: [...], pause }     ← from the app only (Settings → Risk enforcement → Emergency
//                                                                 unblock): lift today's blocks, optionally pausing the rules
import fs from 'node:fs';
import path from 'node:path';

const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); };

/** The wall clock in a time zone: { y, m, d, h, min, wd (0 = Sunday), offsetMin }. */
export function zoneClock(tz, at = new Date()) {
  let parts;
  try {
    parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' }).formatToParts(at).map((x) => [x.type, x.value]));
  } catch {
    return zoneClock(undefined, at);
  }
  const y = Number(parts.year), m = Number(parts.month), d = Number(parts.day), h = Number(parts.hour) % 24, min = Number(parts.minute), s = Number(parts.second);
  const asUtc = Date.UTC(y, m - 1, d, h, min, s);
  const offsetMin = Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { y, m, d, h, min, wd, offsetMin };
}

const toMin = (s) => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Is the wall-clock minute `now` (with weekday `wd`) inside one of the windows? No windows = always. */
export function inWindows(windows, days, now, wd) {
  const list = (windows || []).map((w) => [toMin(w.from), toMin(w.to)]).filter(([a, b]) => a != null && b != null && a !== b);
  const dayOk = (d) => !Array.isArray(days) || !days.length || days.includes(d);
  if (!list.length) return dayOk(wd);
  return list.some(([a, b]) => (a < b ? dayOk(wd) && now >= a && now < b : (now >= a && dayOk(wd)) || (now < b && dayOk((wd + 6) % 7)))); // b < a: runs past midnight
}

/** Minutes until the next window opens or the current one closes (for the add-on's status line), or null. */
export function nextChange(windows, days, now, wd) {
  const inside = inWindows(windows, days, now, wd);
  for (let k = 1; k <= 8 * 1440; k++) {
    const t = now + k, w = (wd + Math.floor(t / 1440)) % 7;
    if (inWindows(windows, days, t % 1440, w) !== inside) return k;
  }
  return null;
}

export function createRiskHandler(dataDir, { log = () => {}, now = () => Date.now() } = {}) {
  const file = path.join(dataDir, 'atas-sync', 'risk.json');
  let rules = readJson(file, { tz: '', accounts: [], tiers: {}, at: 0 });
  // each platform's last report (ATAS's Journal Sync, RoninFlowX's …), kept in memory; `status` is them combined
  const statuses = {};
  let status = null;
  /** The reports as one: the platforms enforcing right now (their accounts together), else the latest report. */
  function combined() {
    const fresh = Object.values(statuses).filter((x) => now() - x.receivedAt < 30000);
    const on = fresh.filter((x) => x.enforcing).sort((a, b) => b.receivedAt - a.receivedAt);
    if (on.length > 1) {
      const seen = new Set();
      const accounts = on.flatMap((x) => x.accounts || []).filter((a) => a && !seen.has(a.account) && seen.add(a.account));
      return { ...on[0], accounts, platforms: on.map((x) => x.platform || 'ATAS'), guard: on.every((x) => x.guard !== false) };
    }
    if (on.length) return { ...on[0], platforms: [on[0].platform || 'ATAS'] };
    return Object.values(statuses).sort((a, b) => b.receivedAt - a.receivedAt)[0] || null;
  }
  const lockFile = path.join(dataDir, 'atas-sync', 'locks.json');
  const saved = readJson(lockFile, {});
  // account → { day: dayStartUtc, flatten, at }: blocked from the HUD; pauses: rules paused for the day; clears: when a
  // rule's block was lifted (the add-on lifts any block it set before then)
  let locks = saved.locks || (saved.pauses || saved.clears ? {} : saved);
  let pauses = saved.pauses || {};
  let clears = saved.clears || {};
  const saveLocks = () => writeJson(lockFile, { locks, pauses, clears });

  const send = (res, code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); };
  const body = (req) => new Promise((resolve, reject) => { let t = ''; req.setEncoding('utf8'); req.on('data', (c) => { t += c; if (t.length > 2e6) req.destroy(); }); req.on('end', () => { try { resolve(JSON.parse(t || '{}')); } catch (e) { reject(e); } }); req.on('error', reject); });

  /** What the add-on gets: every account's rules, with the trading window worked out for right now. */
  function forAddon() {
    const at = new Date(now());
    const c = zoneClock(rules.tz, at);
    const nowMin = c.h * 60 + c.min;
    const dayStartUtc = Date.UTC(c.y, c.m - 1, c.d) - c.offsetMin * 60000; // midnight in your time zone
    const lockOf = (id) => { const l = locks[id]; return l && l.day === dayStartUtc ? l : null; };
    const pausedOf = (id) => pauses[id]?.day === dayStartUtc;
    const clearOf = (id) => (clears[id]?.day === dayStartUtc ? clears[id].at : 0);
    const known = new Set((rules.accounts || []).filter((a) => a.on).map((a) => a.account));
    // accounts you blocked from the HUD that RoninFlow doesn't enforce: still blocked, with no other rules
    const manualOnly = Object.keys(locks).filter((id) => lockOf(id) && !known.has(id))
      .map((id) => ({ account: id, on: true, manualOnly: true, setAtas: false, manualLock: true, manualFlatten: !!locks[id].flatten, windowed: false, inWindow: true, windowChangeMin: null }));
    return {
      at: rules.at || 0,
      serverUtc: at.getTime(),
      dayStartUtc,
      tz: rules.tz || '',
      accounts: (rules.accounts || []).map((a) => {
        const windowed = (a.windows || []).some((w) => toMin(w.from) != null && toMin(w.to) != null);
        const allowed = inWindows(a.windows, a.days, nowMin, c.wd);
        const l = a.on ? lockOf(a.account) : null;
        return { ...a, windowed, inWindow: allowed, windowChangeMin: windowed || (a.days || []).length < 7 ? nextChange(a.windows, a.days, nowMin, c.wd) : null, manualLock: !!l, manualFlatten: !!l?.flatten, paused: pausedOf(a.account), clearAt: clearOf(a.account) };
      }).concat(manualOnly),
    };
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://x');
    const route = url.pathname.replace(/^\/api\/atas\/risk/, '') || '/';
    try {
      if (route === '/rules' && req.method === 'GET') return send(res, 200, forAddon());
      if (route === '/rules' && req.method === 'POST') {
        const b = await body(req);
        publish(b);
        return send(res, 200, { ok: true });
      }
      if (route === '/status' && req.method === 'POST') {
        const b = await body(req);
        const platform = String(b.platform || 'ATAS').slice(0, 40);
        statuses[platform] = { ...b, platform, receivedAt: now() };
        status = combined();
        return send(res, 200, { ok: true });
      }
      if (route === '/lock' && req.method === 'POST') {
        const b = await body(req);
        const ids = Array.isArray(b.accounts) ? b.accounts.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 80)).slice(0, 200) : [];
        if (!ids.length) return send(res, 400, { error: 'no accounts' });
        const day = forAddon().dayStartUtc;
        for (const [id, l] of Object.entries(locks)) if (l.day !== day) delete locks[id]; // yesterday's are gone
        for (const id of ids) locks[id] = { day, flatten: !!b.flatten, at: now() };
        saveLocks();
        log(`[risk] blocked for the day: ${ids.length} account(s)${b.flatten ? ', flattened' : ''}`);
        return send(res, 200, { ok: true, accounts: ids, dayStartUtc: day });
      }
      if (route === '/unlock' && req.method === 'POST') {
        const b = await body(req);
        const ids = Array.isArray(b.accounts) ? b.accounts.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 80)).slice(0, 200) : [];
        if (!ids.length) return send(res, 400, { error: 'no accounts' });
        const day = forAddon().dayStartUtc;
        for (const id of ids) {
          delete locks[id];
          clears[id] = { day, at: now() };
          if (b.pause) pauses[id] = { day, at: now() };
        }
        saveLocks();
        log(`[risk] EMERGENCY UNBLOCK: ${ids.join(', ')}${b.pause ? ' (rules paused until midnight)' : ''}`);
        return send(res, 200, { ok: true, accounts: ids });
      }
      if (route === '/unpause' && req.method === 'POST') {
        const b = await body(req);
        const ids = Array.isArray(b.accounts) ? b.accounts.filter((x) => typeof x === 'string') : [];
        for (const id of ids) delete pauses[id];
        saveLocks();
        return send(res, 200, { ok: true });
      }
      if (route === '/status' && req.method === 'GET') {
        const r = forAddon();
        const today = (m) => Object.entries(m).filter(([, v]) => v?.day === r.dayStartUtc).map(([id, v]) => ({ account: id, at: v.at || 0, flatten: !!v.flatten }));
        status = combined();
        return send(res, 200, { status, rules: r, blocks: { manual: today(locks), paused: today(pauses) } });
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      return send(res, 400, { error: e.message });
    }
  }
  /** For the HUD: the rules as the add-on sees them, every account's tier, and the add-on's last report. */
  handler.snapshot = () => ({ rules: forAddon(), tiers: rules.tiers || {}, status: (status = combined()) });
  function publish(b) {
    const accounts = Array.isArray(b.accounts) ? b.accounts.filter((a) => a && typeof a.account === 'string').slice(0, 200) : [];
    const tiers = b.tiers && typeof b.tiers === 'object' ? b.tiers : {};
    const next = { tz: typeof b.tz === 'string' ? b.tz : '', accounts, tiers, at: now() };
    const changed = JSON.stringify([next.tz, next.accounts, next.tiers]) !== JSON.stringify([rules.tz, rules.accounts, rules.tiers]);
    rules = next;
    if (changed) { writeJson(file, rules); log(`[risk] rules for ${accounts.filter((a) => a.on).length} account(s)`); }
  }
  handler.publish = publish;
  return handler;
}
