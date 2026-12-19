/**
 * Which trade-table columns are hidden: the ones you picked (saved in settings as { hidden, known }), plus the
 * default for any column added since you last changed them. Columns that no longer exist are dropped.
 */
export function hiddenColumns(saved, cols) {
  if (!saved || !Array.isArray(saved.hidden)) return cols.filter((c) => c.hidden).map((c) => c.id);
  const ids = new Set(cols.map((c) => c.id));
  const known = new Set(saved.known || []);
  return [...saved.hidden.filter((id) => ids.has(id)), ...cols.filter((c) => c.hidden && !known.has(c.id) && !saved.hidden.includes(c.id)).map((c) => c.id)];
}
