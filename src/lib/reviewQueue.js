/** Where a one-by-one review stands. next: the following trade not reviewed yet (null at the end); prev: the one before, reviewed or not. */
export function queueStep(ids, byId, at) {
  const here = ids.filter((id) => byId.has(id)), i = here.indexOf(at);
  const open = (id) => !byId.get(id).reviewed;
  return { left: here.filter(open).length, next: i < 0 ? null : here.slice(i + 1).find(open) ?? null, prev: i < 0 ? here[here.length - 1] ?? null : here[i - 1] ?? null };
}
