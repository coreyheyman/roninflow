// The files you have imported, newest first, and taking any one of them back. An import remembers the trades it
// added, the ones it replaced (with their notes), the ones it found already here, and the dates it replaced, so an
// older one can go without disturbing what a later one did.
const KEEP = 20, KEEP_IDS = 40000;
const dayOf = (t) => String(t.entry || '').slice(0, 10);
const same = (t) => [t.accountId, t.symbol, String(t.entry || '').slice(0, 19), String(t.exit || '').slice(0, 19), t.direction, Number(t.qty), Number(t.entryPrice || 0).toFixed(2), Number(t.exitPrice || 0).toFixed(2), Number(t.pnl).toFixed(2)].join('|');
const worked = (t) => !!(t.notes || t.rating || t.strategyId || t.screenshots?.length || t.tags?.length || t.blockers?.length);

/** Every import that can be taken back. Journals from before the list existed remember only their last one. */
export const importsOf = (state) => (state.lastImport ? [{ id: 'last', ...state.lastImport }, ...(state.imports || [])] : state.imports || []);

/** The list with a new import on top. The oldest drop off once there are too many to keep. */
export function rememberImport(state, entry) {
  const out = [];
  let ids = 0;
  for (const x of [entry, ...importsOf(state)]) {
    ids += (x.added?.length || 0) + (x.matched?.length || 0) + (x.replaced?.length || 0) * 10;
    if (out.length && (out.length >= KEEP || ids > KEEP_IDS)) break;
    out.push(x);
  }
  return out;
}

/** Takes one import back: its trades go, and the ones it replaced return with their notes. */
export function undoImport(state, id) {
  const list = importsOf(state), at = id === undefined ? 0 : list.findIndex((x) => x.id === id), u = list[at];
  if (!u) return state;
  const mine = new Set(u.added);
  // the imports that came after it, oldest first, as copies that can be handed what passes on to them
  const later = list.slice(0, at).reverse().map((x) => ({ ...x, added: [...x.added], replaced: [...(x.replaced || [])], accounts: [...(x.accounts || [])] }));
  for (const L of later) {
    for (const t of L.matched || []) if (mine.delete(t)) L.added.push(t); // also in a later file: that one keeps it
    L.replaced = L.replaced.filter((t) => !mine.has(t.id));
  }
  let trades = state.trades.filter((t) => !mine.has(t.id));
  const have = new Set(trades.map((t) => t.id)), laterIds = new Set(later.flatMap((L) => L.added));
  const back = [];
  for (const r of u.replaced || []) {
    if (have.has(r.id)) continue;
    // a later file replaced these dates too, so the trade belongs to what undoing that one brings back
    const L = later.find((x) => (x.ranges || []).some((q) => q.accountId === r.accountId && dayOf(r) >= q.from && dayOf(r) <= q.to));
    const twin = trades.find((t) => laterIds.has(t.id) && same(t) === same(r));
    if (twin) { // the later file brought the same trade in again: one copy, with your notes
      laterIds.delete(twin.id);
      if (worked(r) && !worked(twin)) trades = trades.map((t) => (t === twin ? { ...r, id: twin.id } : t));
    } else if (L) L.replaced.push(r);
    else back.push(r);
  }
  trades = [...trades, ...back];
  const used = new Set([...trades.map((t) => t.accountId), ...(state.payouts || []).map((p) => p.accountId || p.account)]);
  const accounts = state.accounts.filter((a) => !(u.accounts || []).includes(a.id) || used.has(a.id));
  const kept = (u.accounts || []).filter((a) => used.has(a));
  if (kept.length && later.length) later[0].accounts = [...new Set([...later[0].accounts, ...kept])];
  return { ...state, trades, accounts, lastImport: null, imports: [...later.reverse(), ...list.slice(at + 1)] };
}

/** What undoing would do, in numbers, and how many of its trades have been worked on since. */
export function undoPreview(state, id) {
  const list = importsOf(state), u = id === undefined ? list[0] : list.find((x) => x.id === id);
  if (!u) return null;
  const next = undoImport(state, id), after = new Set(next.trades.map((t) => t.id)), before = new Set(state.trades.map((t) => t.id));
  const gone = state.trades.filter((t) => !after.has(t.id));
  return { id: u.id, title: u.title, at: u.at, remove: gone.length, restore: next.trades.filter((t) => !before.has(t.id)).length, edited: gone.filter(worked).length };
}
