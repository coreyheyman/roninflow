// One trade can reach the journal twice: from RoninFlowX (or another connector, marked by `connId`) and from
// the ATAS sync (marked by `atasId`). Whichever arrives second is normally linked to the first, but not when
// ATAS splits a position into several fills or the records arrive in another order. This pass merges any such
// pair that is left: same account, symbol, side and size, prices within a hundredth, entry and exit within 2 s.
// The connector copy's id, notes, tags, rating and review are kept; the ATAS fills are attached to it.

const ms = (iso) => new Date(iso).getTime();
const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;
const USER = ['tags', 'blockers', 'notes', 'plan', 'rating', 'reviewed', 'screenshots', 'strategyId'];

const twins = (c, a) => c.accountId === a.accountId && c.symbol === a.symbol && c.direction === a.direction
  && Number(c.qty) === Number(a.qty) && near(c.entryPrice, a.entryPrice) && near(c.exitPrice, a.exitPrice)
  && Math.abs(ms(c.entry) - ms(a.entry)) <= 2000 && Math.abs(ms(c.exit) - ms(a.exit)) <= 2000;

const uniq = (list) => [...new Set(list.filter((x) => x !== undefined && x !== null && x !== ''))];

function merge(c, a) {
  const notes = uniq([c.notes, a.notes].map((n) => String(n || '').trim()));
  return {
    ...a,
    ...Object.fromEntries(USER.map((k) => [k, c[k]]).filter(([, v]) => v !== undefined)),
    id: c.id,
    connId: c.connId,
    contract: c.contract || a.contract,
    source: c.source || a.source,
    notes: notes.join('\n'),
    tags: uniq([...(c.tags || []), ...(a.tags || [])]),
    blockers: uniq([...(c.blockers || []), ...(a.blockers || [])]),
    screenshots: uniq([...(c.screenshots || []), ...(a.screenshots || [])]),
    rating: Math.max(Number(c.rating) || 0, Number(a.rating) || 0),
    reviewed: !!(c.reviewed || a.reviewed),
    strategyId: c.strategyId || a.strategyId || null,
  };
}

/** Merges connector/ATAS twins. Returns the same array when there are none. Ambiguous matches are left alone. */
export function mergeTwins(trades) {
  const conn = [], atas = [];
  trades.forEach((t, i) => {
    if (!t || !t.entry || !t.exit) return;
    if (t.connId && !t.atasId) conn.push(i);
    else if (t.atasId && !t.connId) atas.push(i);
  });
  if (!conn.length || !atas.length) return trades;
  const out = [...trades];
  const gone = new Set();
  for (const i of conn) {
    const found = atas.filter((j) => !gone.has(j) && twins(trades[i], trades[j]));
    if (found.length !== 1) continue;
    // the ATAS record must not match another connector trade either
    if (conn.filter((k) => twins(trades[k], trades[found[0]])).length !== 1) continue;
    out[i] = merge(trades[i], trades[found[0]]);
    gone.add(found[0]);
  }
  return gone.size ? out.filter((_, k) => !gone.has(k)) : trades;
}
