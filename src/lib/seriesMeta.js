// What each macro series actually measures: its units, whether it is seasonally adjusted, before or after inflation,
// how the page transforms it, when it usually comes out and whether past figures change. Pure data, no React.
import { SERIES, seriesDef } from './fredSeries.js';

const D = 86400000;
// [units as published, adjustment, basis, days from the observation date to its usual release, are past figures revised?]
// Monthly and quarterly observations carry the first day of their period, so their lag counts from there.
const RATE = ['Percent per year', 'n', 'nominal', 1, 0], REAL = ['Percent per year', 'n', 'real', 1, 0], IMPL = ['Percentage points', 'n', 'gap', 1, 0];
const FXR = (units) => [units, 'n', 'nominal', 7, 0], OEC = ['Percent per year, monthly average', 'n', 'nominal', 50, 1];
const JOB = ['Percent of the labor force', 'sa', 'count', 36, 1], IDX = ['Index points', 'n', 'nominal', 1, 0];
const M = {
  DGS1: RATE, DGS2: RATE, DGS5: RATE, DGS10: RATE, DGS20: RATE, DGS30: RATE, DGS3MO: RATE, T10Y2Y: IMPL, T10Y3M: IMPL,
  DFII5: REAL, DFII10: REAL, DFII30: REAL, T5YIE: IMPL, T10YIE: IMPL, T5YIFR: IMPL, MORTGAGE30US: ['Percent per year', 'n', 'nominal', 1, 0],
  WALCL: ['Dollars, Wednesday level', 'n', 'nominal', 1, 1], WRESBAL: ['Dollars, week average', 'n', 'nominal', 1, 1], WTREGEN: ['Dollars, week average', 'n', 'nominal', 1, 1], RRPONTSYD: ['Dollars', 'n', 'nominal', 1, 0],
  BOGMBASE: ['Dollars, monthly average', 'n', 'nominal', 56, 1], M1SL: ['Dollars, monthly average', 'sa', 'nominal', 56, 1], M2SL: ['Dollars, monthly average', 'sa', 'nominal', 56, 1], M2V: ['Times a year each dollar is spent', 'sa', 'ratio', 121, 1],
  SOFR: RATE, DFF: RATE, DFEDTARU: ['Percent per year', 'n', 'nominal', 0, 0], NETLIQ: ['Dollars', 'n', 'nominal', 1, 1],
  BAMLH0A0HYM2: ['Percentage points over Treasuries', 'n', 'gap', 1, 0], BAMLC0A0CM: ['Percentage points over Treasuries', 'n', 'gap', 1, 0], BAMLH0A3HYC: ['Percentage points over Treasuries', 'n', 'gap', 1, 0],
  TOTLL: ['Dollars', 'sa', 'nominal', 9, 1], DPSACBW027SBOG: ['Dollars', 'sa', 'nominal', 9, 1], CCLACBW027SBOG: ['Dollars', 'sa', 'nominal', 9, 1],
  DRBLACBS: ['Percent of loans 30+ days late', 'sa', 'ratio', 142, 1], DRSFRMACBS: ['Percent of loans 30+ days late', 'sa', 'ratio', 142, 1], DRCCLACBS: ['Percent of loans 30+ days late', 'sa', 'ratio', 142, 1],
  STLFSI4: ['Standard deviations from average', 'n', 'score', 7, 2], NFCI: ['Standard deviations from average', 'n', 'score', 5, 2], ANFCI: ['Standard deviations from average', 'n', 'score', 5, 2],
  SP500: IDX, NASDAQCOM: IDX, NASDAQ100: IDX, DJIA: IDX, VIXCLS: ['Percent a year, implied', 'n', 'nominal', 1, 0],
  DCOILWTICO: ['Dollars per barrel', 'n', 'nominal', 7, 0], DCOILBRENTEU: ['Dollars per barrel', 'n', 'nominal', 7, 0], DHHNGSP: ['Dollars per million BTU', 'n', 'nominal', 7, 0], PCOPPUSDM: ['Dollars per pound, monthly average', 'n', 'nominal', 50, 1],
  DTWEXBGS: ['Index, 2006 = 100', 'n', 'nominal', 7, 0], DTWEXEMEGS: ['Index, 2006 = 100', 'n', 'nominal', 7, 0], DTWEXAFEGS: ['Index, 2006 = 100', 'n', 'nominal', 7, 0],
  DEXUSEU: FXR('Dollars per euro. Up means a stronger euro'), DEXUSUK: FXR('Dollars per pound. Up means a stronger pound'), DEXUSAL: FXR('Dollars per Australian dollar. Up means a stronger Aussie'), DEXUSNZ: FXR('Dollars per New Zealand dollar. Up means a stronger kiwi'),
  DEXJPUS: FXR('Yen per dollar. Up means a weaker yen'), DEXSZUS: FXR('Francs per dollar. Up means a weaker franc'), DEXCAUS: FXR('Canadian dollars per dollar. Up means a weaker loonie'), DEXCHUS: FXR('Yuan per dollar. Up means a weaker yuan'), DEXMXUS: FXR('Pesos per dollar. Up means a weaker peso'),
  UNRATE: JOB, U6RATE: JOB, PAYEMS: ['Jobs, thousands', 'sa', 'count', 36, 1], ICSA: ['People, thousands', 'sa', 'count', 5, 1], CCSA: ['People, thousands', 'sa', 'count', 12, 1], UNEMPLOY: ['People, thousands', 'sa', 'count', 36, 1],
  CES0500000003: ['Dollars per hour', 'sa', 'nominal', 36, 1], JTSJOL: ['Openings, thousands', 'sa', 'count', 66, 1], JTSQUR: ['Percent of jobs', 'sa', 'ratio', 66, 1], JTSLDR: ['Percent of jobs', 'sa', 'ratio', 66, 1],
  GDPC1: ['Chained dollars', 'saar', 'real', 121, 1], A191RL1Q225SBEA: ['Percent, annual rate', 'saar', 'real', 121, 1], INDPRO: ['Index, 2017 = 100', 'sa', 'real', 47, 1], DGORDER: ['Dollars', 'sa', 'nominal', 57, 1], RSAFS: ['Dollars', 'sa', 'nominal', 46, 1],
  CSUSHPISA: ['Index, January 2000 = 100', 'sa', 'nominal', 88, 1], HOUST: ['Homes, thousands, annual rate', 'saar', 'count', 49, 1], PERMIT: ['Homes, thousands, annual rate', 'saar', 'count', 49, 1],
  UMCSENT: ['Index, 1966 = 100', 'n', 'score', 58, 0], PSAVERT: ['Percent of income after tax', 'saar', 'ratio', 60, 1], RECPROUSM156N: ['Percent chance', 'n', 'score', 62, 2], CFNAI: ['Standard deviations from trend', 'sa', 'score', 54, 2],
  CPIAUCSL: ['Index, 1982-84 = 100', 'sa', 'price', 43, 1], CPILFESL: ['Index, 1982-84 = 100', 'sa', 'price', 43, 1], CUSR0000SAH1: ['Index, 1982-84 = 100', 'sa', 'price', 43, 1], PCEPI: ['Index, 2017 = 100', 'sa', 'price', 60, 1], PCEPILFE: ['Index, 2017 = 100', 'sa', 'price', 60, 1],
  PPIFIS: ['Index, November 2009 = 100', 'sa', 'price', 45, 1], PPIACO: ['Index, 1982 = 100', 'n', 'price', 45, 1], CORESTICKM159SFRBATL: ['Percent on a year earlier', 'sa', 'price', 43, 1], IR: ['Index, 2000 = 100', 'n', 'price', 46, 1],
  MICH: ['Percent expected over a year', 'n', 'gap', 58, 0], EXPINF1YR: ['Percent a year, expected', 'n', 'gap', 14, 0], EXPINF10YR: ['Percent a year, expected', 'n', 'gap', 14, 0],
  CP0000EZ19M086NEST: ['Index', 'n', 'price', 50, 1], ECBDFR: ['Percent per year', 'n', 'nominal', 1, 0], IUDSOIA: ['Percent per year', 'n', 'nominal', 2, 0],
};
const BY_PREFIX = [
  [/^IRLTLT01/, OEC], [/^IRSTCI01/, OEC], [/^LRHUTTTT..Q/, ['Percent of the labor force', 'sa', 'count', 140, 1]], [/^LRHUTTTT/, ['Percent of the labor force', 'sa', 'count', 60, 1]],
  [/^CPALTT01..Q/, ['Percent on a year earlier', 'n', 'price', 125, 1]], [/^CPALTT01/, ['Percent on a year earlier', 'n', 'price', 50, 1]], [/^PDPOS/, ['Dollars, net of short positions', 'n', 'nominal', 8, 1]],
];
const ADJ = { n: 'Not seasonally adjusted', sa: 'Seasonally adjusted', saar: 'Seasonally adjusted annual rate' };
const BASIS = {
  nominal: 'Nominal: not corrected for inflation', real: 'Real: inflation taken out', price: 'A price index: this is inflation itself', gap: 'A gap or expectation', ratio: 'A share or ratio', count: 'A count, so inflation doesn’t apply', score: 'A score with no unit',
};
const REVISED = ['Past figures are not normally changed', 'Recent figures are often revised', 'The whole history is recalculated with each release'];

/** Usual days from an observation's date to its release. */
export const lagOf = (id) => { const d = SERIES[id]; if (d?.derive) return Math.max(...d.derive.map(lagOf)); return (M[id] || BY_PREFIX.find(([re]) => re.test(id))?.[1] || [0, 0, 0, 7])[3]; };

/** Everything worth knowing about a series before comparing it: { units, shown, adjusted, basis, release, revised } */
export function metaOf(id) {
  const def = seriesDef(id);
  if (id.startsWith('cot:')) return { units: 'Contracts, long minus short', shown: 'As published', adjusted: ADJ.n, basis: BASIS.count, release: 'Two business days after the positions', revised: REVISED[0], lag: 2 };
  const m = M[id] || BY_PREFIX.find(([re]) => re.test(id))?.[1];
  if (!m) return null;
  const lag = lagOf(id);
  const shown = def.tf === 'yoy' ? 'Percent change on the same date a year earlier (this figure ÷ the one 12 months before)'
    : def.tf === 'diff' ? 'Change from the previous print'
      : def.derive ? 'Calculated here from several series, each at its latest figure on that date' : 'As published';
  const release = lag <= 1 ? 'Same or next business day' : lag <= 14 ? `About ${lag} days after the date shown` : `About ${lag} days after the start of the period shown`;
  return { units: m[0], shown, adjusted: ADJ[m[1]], basis: BASIS[m[2]], release, revised: REVISED[m[4]], lag };
}

/** Is a series behind its own schedule? Longest normal wait: one period, the usual lag, and a few days' grace. */
export function overdue(id, lastDate, freq, now = Date.now()) {
  if (!lastDate) return false;
  const period = { d: 4, w: 7, m: 31, q: 92 }[freq] || 31;
  return now - Date.parse(lastDate) > (period + lagOf(id) + (freq === 'd' ? 4 : freq === 'w' ? 5 : 14)) * D;
}

const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
/** The figures as a spreadsheet, with what each column means above them. series: [{ id, label?, obs }] */
export function toCsv(series, { source = 'FRED, Federal Reserve Bank of St. Louis', range = '', now = new Date() } = {}) {
  const rows = [['Source', source], ['Downloaded', now.toISOString()], ...(range ? [['Range', range]] : [])];
  for (const s of series) {
    const m = metaOf(s.id), d = seriesDef(s.id);
    const scale = { usdB: 'shown in billions', k: 'shown in thousands' }[d.unit];
    rows.push([s.id, s.label || d.label, m ? [m.units, scale, m.shown, m.adjusted, m.basis, `Released: ${m.release.toLowerCase()}`, m.revised].filter(Boolean).join('. ') : '']);
  }
  rows.push([], ['date', ...series.map((s) => s.id)]);
  const maps = series.map((s) => new Map(s.obs));
  // a blank means no figure that day; nothing is carried forward
  for (const date of [...new Set(series.flatMap((s) => s.obs.map((r) => r[0])))].sort()) rows.push([date, ...maps.map((m) => m.get(date) ?? '')]);
  return `\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
