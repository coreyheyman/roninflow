// Three-way merge for a journal save that another window beat to the server: your changes since the last copy you
// had (base), laid over the newer copy (remote). Pure, so it's tested on its own (tests/mergeState.test.mjs).
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const idOf = (x) => (x && typeof x === 'object' && x.id != null ? String(x.id) : null);
/** lists of things with ids (trades, accounts, notes …): your added, changed and deleted items laid over theirs */
function mergeList(base, local, remote, log, path) {
  if (![...base, ...local, ...remote].every(idOf)) return same(local, base) ? remote : local;
  const B = new Map(base.map((x) => [idOf(x), x])), L = new Map(local.map((x) => [idOf(x), x])), R = new Set(remote.map(idOf));
  const identity = x => x?.connId ? JSON.stringify([x.accountId,x.connId]) : null;
  const conn = new Set(remote.map(identity).filter(Boolean));
  const atas = new Set(remote.map((x) => x.atasId).filter(Boolean));
  const out = [];
  for (const r of remote) {
    const k = idOf(r), b = B.get(k), l = L.get(k);
    if (b && !l) continue;                         // you deleted it
    out.push(b && l && !same(l,b) ? mergeStates(b,l,r,log,[...path,k]) : l && !b ? l : r);            // you changed it → yours, else theirs
  }
  // yours that are new — unless the other window already added the same ATAS trade
  const added = local.filter((l) => !B.has(idOf(l)) && !R.has(idOf(l)) && !conn.has(identity(l)) && !(l.atasId && atas.has(l.atasId)));
  return [...added, ...out];
}
/** `log` collects texts both windows changed: yours is kept, and the other one is listed so it isn't lost. */
export function mergeStates(base, local, remote, log = null, path = []) {
  if (!base || typeof base !== 'object' || !remote || typeof remote !== 'object') return local;
  const out = { ...remote };
  for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    const b = base[k], l = local[k], r = remote[k];
    if (same(l, b)) continue; // you didn't touch it: theirs
    if (k === 'screenshots' && Array.isArray(l) && Array.isArray(r)) {
      const prior = new Set(b || []);
      out[k] = [...new Set([...r.filter(x=>!prior.has(x) || l.includes(x)), ...l.filter(x=>!prior.has(x))])];
    } else if (Array.isArray(l) && Array.isArray(r)) out[k] = mergeList(Array.isArray(b) ? b : [], l, r, log, [...path, k]);
    else if (l && r && b && typeof l === 'object' && typeof r === 'object' && typeof b === 'object' && !Array.isArray(l)) out[k] = mergeStates(b, l, r, log, [...path, k]);
    else {
      out[k] = l;
      if (log && path[0] !== 'settings' && !same(r, b) && typeof r === 'string' && r.trim()) log.push({ path: [...path, k], theirs: r.slice(0, 20000) });
    }
  }
  return out;
}
