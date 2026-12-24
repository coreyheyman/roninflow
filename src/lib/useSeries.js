// Loading macro series for the Macro pages (see fredSeries.js for the catalogue and the maths).
import { useMemo } from 'react';
import { useMacro } from './macro';
import { SERIES, rawIds, buildSeries, isoDay } from './fredSeries';
import { knownAt } from './vintage';

const DAY = 86400000;

/** Rebuild loaded series as they stood at a moment. */
export const seriesAt = (ids, got, ms, from = null) => buildSeries(ids, got, { from, known: (id, s) => knownAt(id, s?.obs, s?.v, ms) });

/** Load series by id (obs: everything loaded, view: just the chosen range): { series: { id: { obs, def, error } }, loading, error, refreshing, reload }.
 *  With `history`, `got` also carries what each figure said before it was changed (see vintage.js). */
export function useSeries(ids, from, { history = false } = {}) {
  const raw = rawIds(ids);
  const fred = raw.filter((id) => SERIES[id]?.src !== 'pd' && !id.startsWith('cot:'));
  const pd = raw.filter((id) => SERIES[id]?.src === 'pd');
  // yoy and diff need history from before the range
  // at least ~13 months, so the 1-year range and year-on-year maths always have data; yoy/diff need a year more
  const needsPad = ids.some((id) => SERIES[id]?.tf || SERIES[id]?.derive?.some((x) => SERIES[x]?.tf));
  const floor = isoDay(Date.now() - (needsPad ? 800 : 400) * DAY);
  const reqFrom = from ? (needsPad ? isoDay(Math.min(Date.parse(from) - 400 * DAY, Date.parse(floor))) : (from < floor ? from : floor)) : null;
  const q = (list) => `ids=${encodeURIComponent(list.join(','))}${reqFrom ? `&from=${reqFrom}` : ''}${history ? '&history=1' : ''}`;
  const a = useMacro(fred.length ? `/api/macro/fred?${q(fred)}` : null);
  const b = useMacro(pd.length ? `/api/macro/fred/pd?${q(pd)}` : null);
  const got = useMemo(() => ({ ...(a.data?.series || {}), ...(b.data?.series || {}) }), [a.data, b.data]);
  const series = useMemo(() => buildSeries(ids, got, { from }), [got, ids.join(','), from]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    series, got,
    loading: (fred.length && a.loading && !a.data) || (pd.length && b.loading && !b.data),
    error: a.error || b.error,
    refreshing: !!(a.data?.refreshing || b.data?.refreshing),
    reload: () => { a.reload(); b.reload(); },
  };
}
