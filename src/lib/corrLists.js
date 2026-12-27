// The market lists the Correlation Matrix can show: the built-in majors, and your own named lists of daily series.
import { SERIES, seriesDef } from './fredSeries.js';

export const BASE = [['DEXUSEU', 'EURUSD'], ['DEXUSUK', 'GBPUSD'], ['DEXJPUS', 'USDJPY'], ['DEXSZUS', 'USDCHF'], ['DEXCAUS', 'USDCAD'], ['DEXUSAL', 'AUDUSD'], ['DEXUSNZ', 'NZDUSD'], ['SP500', 'SPX'], ['NASDAQ100', 'NDX'], ['DJIA', 'DJIA']];
export const EXTRA = [['DTWEXBGS', 'DXY broad'], ['DGS10', 'US 10Y'], ['VIXCLS', 'VIX'], ['DCOILWTICO', 'WTI'], ['BAMLH0A0HYM2', 'HY spread']];
const SHORT = Object.fromEntries([...BASE, ...EXTRA, ['NASDAQCOM', 'Nasdaq'], ['DCOILBRENTEU', 'Brent'], ['DHHNGSP', 'Nat gas'], ['DGS2', 'US 2Y'], ['DGS5', 'US 5Y'], ['DGS30', 'US 30Y'], ['DGS1', 'US 1Y'], ['DGS20', 'US 20Y'], ['DGS3MO', '3M bill'], ['T10Y2Y', '10Y−2Y'], ['T10Y3M', '10Y−3M'], ['DFII10', 'Real 10Y'], ['DFII5', 'Real 5Y'], ['DFII30', 'Real 30Y'], ['BAMLC0A0CM', 'IG spread'], ['BAMLH0A3HYC', 'CCC spread'], ['T5YIE', 'BE 5Y'], ['T10YIE', 'BE 10Y'], ['T5YIFR', '5Y5Y'], ['DTWEXEMEGS', 'DXY EM'], ['DTWEXAFEGS', 'DXY adv.']]);
export const MIN_MARKETS = 2, MAX_MARKETS = 16;

/** Only series with a figure every day can be compared by daily moves. */
export const isDaily = (id) => SERIES[id]?.demo?.[1] === 'd';
export const shortLabel = (id) => SHORT[id] || seriesDef(id).label;

/** What to show for these settings: { list (null for the majors), markets: [[id, label]] }. */
export function corrMarkets(settings = {}) {
  const list = (settings.corrLists || []).find((l) => l.id === settings.corrList) || null;
  if (!list) return { list, markets: [...BASE, ...EXTRA.filter(([id]) => (settings.corrExtra || []).includes(id))] };
  return { list, markets: [...new Set(list.ids)].filter(isDaily).slice(0, MAX_MARKETS).map((id) => [id, shortLabel(id)]) };
}
