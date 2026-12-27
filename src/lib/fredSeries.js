// The macro data series the Macro pages show (FRED and the New York Fed), how each one is labelled, scaled and
// formatted, how pages group them, and the hook that loads them. Pure data + maths, shared by every series page.

const DAY = 86400000;
// unit: pct (x.xx%) · usdB ($1,234B) · usd ($12.34) · k (1,234K) · num (plain, dp) — scale multiplies FRED's raw value
// chg: how the change reads — bps (basis points), pp (percentage points shown as %), or the series' own unit
// tf: yoy (percent change on a year earlier) · diff (change on the previous print, e.g. payrolls)
// demo: [latest value, frequency d/w/m/q, typical move per observation, drift per observation] for the public demo
export const SERIES = {
  // ---- rates ----
  DGS1: { label: '1-Year Treasury', unit: 'pct', chg: 'bps', demo: [4.59, 'd', 0.03] },
  DGS2: { label: '2-Year Treasury', unit: 'pct', chg: 'bps', demo: [4.63, 'd', 0.04] },
  DGS5: { label: '5-Year Treasury', unit: 'pct', chg: 'bps', demo: [4.69, 'd', 0.045] },
  DGS10: { label: '10-Year Treasury', unit: 'pct', chg: 'bps', demo: [4.91, 'd', 0.045] },
  DGS20: { label: '20-Year Treasury', unit: 'pct', chg: 'bps', demo: [5.33, 'd', 0.04] },
  DGS30: { label: '30-Year Treasury', unit: 'pct', chg: 'bps', demo: [5.30, 'd', 0.04] },
  DGS3MO: { label: '3-Month Treasury Bill', unit: 'pct', chg: 'bps', demo: [4.36, 'd', 0.015] },
  T10Y2Y: { label: '10Y − 2Y Spread', unit: 'pct', chg: 'bps', demo: [0.28, 'd', 0.02], note: 'Negative = inverted curve, historically a recession warning.' },
  T10Y3M: { label: '10Y − 3M Spread', unit: 'pct', chg: 'bps', demo: [0.55, 'd', 0.025] },
  DFII5: { label: '5-Year TIPS (real yield)', unit: 'pct', chg: 'bps', demo: [2.58, 'd', 0.035] },
  DFII10: { label: '10-Year TIPS (real yield)', unit: 'pct', chg: 'bps', demo: [2.79, 'd', 0.035] },
  DFII30: { label: '30-Year TIPS (real yield)', unit: 'pct', chg: 'bps', demo: [3.19, 'd', 0.03] },
  T5YIE: { label: '5Y Breakeven Inflation', unit: 'pct', chg: 'bps', demo: [2.11, 'd', 0.02] },
  T10YIE: { label: '10Y Breakeven Inflation', unit: 'pct', chg: 'bps', demo: [2.12, 'd', 0.015] },
  T5YIFR: { label: '5Y/5Y Forward Inflation', unit: 'pct', chg: 'bps', demo: [2.13, 'd', 0.015] },
  MORTGAGE30US: { label: '30-Year Mortgage Rate', unit: 'pct', chg: 'bps', demo: [6.84, 'w', 0.06] },
  // ---- policy & liquidity ----
  WALCL: { label: 'Fed Total Assets', unit: 'usdB', scale: 0.001, demo: [6741, 'w', 12, -9] },
  WRESBAL: { label: 'Bank Reserve Balances', unit: 'usdB', scale: 0.001, demo: [3105, 'w', 45] },
  RRPONTSYD: { label: 'Overnight Reverse Repo', unit: 'usdB', demo: [2, 'd', 3, -0.6] },
  WTREGEN: { label: 'Treasury General Account', unit: 'usdB', scale: 0.001, demo: [917, 'w', 35] },
  BOGMBASE: { label: 'Monetary Base (M0)', unit: 'usdB', scale: 0.001, demo: [5460, 'm', 40] },
  M1SL: { label: 'M1 Money Supply', unit: 'usdB', demo: [20167, 'm', 60, 40] },
  M2SL: { label: 'M2 Money Supply', unit: 'usdB', demo: [23533, 'm', 60, 70] },
  M2V: { label: 'Velocity of M2', unit: 'num', dp: 2, demo: [1.42, 'q', 0.01] },
  SOFR: { label: 'SOFR', unit: 'pct', chg: 'bps', demo: [3.94, 'd', 0.01] },
  DFF: { label: 'Effective Fed Funds Rate', unit: 'pct', chg: 'bps', demo: [3.88, 'd', 0.005] },
  DFEDTARU: { label: 'Fed Funds Target (upper)', unit: 'pct', chg: 'bps', demo: [4.0, 'd', 0] },
  NETLIQ: { label: 'Net Liquidity', unit: 'usdB', derive: ['WALCL', 'RRPONTSYD', 'WTREGEN'], fn: (a, b, c) => a - b - c, note: 'Fed assets minus the reverse repo and the Treasury’s account — the cash actually left in the system.' },
  // ---- credit & markets ----
  BAMLH0A0HYM2: { label: 'US High Yield Spread (OAS)', unit: 'pct', chg: 'pp', demo: [3.72, 'd', 0.05] },
  BAMLC0A0CM: { label: 'US Investment Grade Spread (OAS)', unit: 'pct', chg: 'pp', demo: [0.98, 'd', 0.012] },
  BAMLH0A3HYC: { label: 'CCC & Lower Spread (OAS)', unit: 'pct', chg: 'pp', demo: [9.4, 'd', 0.12] },
  TOTLL: { label: 'Bank Loans & Leases', unit: 'usdB', demo: [14264, 'w', 18, 12] },
  DPSACBW027SBOG: { label: 'Bank Deposits', unit: 'usdB', demo: [19825, 'w', 35, 8] },
  CCLACBW027SBOG: { label: 'Consumer Credit (banks)', unit: 'usdB', demo: [1100, 'w', 3, 0.6] },
  DRBLACBS: { label: 'Business Loan Delinquency', unit: 'pct', chg: 'pp', demo: [1.27, 'q', 0.05] },
  DRSFRMACBS: { label: 'Mortgage Delinquency', unit: 'pct', chg: 'pp', demo: [1.86, 'q', 0.05] },
  DRCCLACBS: { label: 'Credit Card Delinquency', unit: 'pct', chg: 'pp', demo: [2.85, 'q', 0.06] },
  STLFSI4: { label: 'St. Louis Fed Financial Stress', unit: 'num', dp: 2, demo: [-0.07, 'w', 0.12] },
  NFCI: { label: 'Chicago Fed Financial Conditions', unit: 'num', dp: 2, demo: [-0.44, 'w', 0.02] },
  ANFCI: { label: 'Adjusted Financial Conditions', unit: 'num', dp: 2, demo: [-0.44, 'w', 0.02] },
  SP500: { label: 'S&P 500', unit: 'num', dp: 0, demo: [7201, 'd', 55, 2.2] },
  NASDAQCOM: { label: 'Nasdaq Composite', unit: 'num', dp: 0, demo: [23734, 'd', 260, 9] },
  NASDAQ100: { label: 'Nasdaq 100', unit: 'num', dp: 0, demo: [25410, 'd', 290, 10] },
  DJIA: { label: 'Dow Jones Industrial Average', unit: 'num', dp: 0, demo: [46210, 'd', 330, 12] },
  VIXCLS: { label: 'VIX', unit: 'num', dp: 2, demo: [26.36, 'd', 1.1] },
  DCOILWTICO: { label: 'WTI Crude', unit: 'usd', demo: [82.24, 'd', 1.4] },
  DCOILBRENTEU: { label: 'Brent Crude', unit: 'usd', demo: [91.8, 'd', 1.5] },
  DHHNGSP: { label: 'Henry Hub Natural Gas', unit: 'usd', demo: [3.42, 'd', 0.12] },
  PCOPPUSDM: { label: 'Copper ($/lb)', unit: 'usd', scale: 1 / 2204.62, demo: [5.48, 'm', 0.15] },
  DTWEXBGS: { label: 'US Dollar Index — Broad', unit: 'num', dp: 1, demo: [123.6, 'd', 0.35] },
  DTWEXEMEGS: { label: 'US Dollar Index — EM', unit: 'num', dp: 1, demo: [132.4, 'd', 0.3] },
  DTWEXAFEGS: { label: 'US Dollar Index — Advanced', unit: 'num', dp: 1, demo: [114.1, 'd', 0.35] },
  // ---- FX (FRED's noon rates) ----
  DEXUSEU: { label: 'EUR/USD', unit: 'num', dp: 4, demo: [1.0842, 'd', 0.004] },
  DEXUSUK: { label: 'GBP/USD', unit: 'num', dp: 4, demo: [1.2611, 'd', 0.005] },
  DEXJPUS: { label: 'USD/JPY', unit: 'num', dp: 2, demo: [152.4, 'd', 0.7] },
  DEXSZUS: { label: 'USD/CHF', unit: 'num', dp: 4, demo: [0.8912, 'd', 0.004] },
  DEXCAUS: { label: 'USD/CAD', unit: 'num', dp: 4, demo: [1.3921, 'd', 0.004] },
  DEXUSAL: { label: 'AUD/USD', unit: 'num', dp: 4, demo: [0.6512, 'd', 0.004] },
  DEXUSNZ: { label: 'NZD/USD', unit: 'num', dp: 4, demo: [0.5904, 'd', 0.004] },
  DEXCHUS: { label: 'USD/CNY', unit: 'num', dp: 4, demo: [7.1822, 'd', 0.012] },
  DEXMXUS: { label: 'USD/MXN', unit: 'num', dp: 3, demo: [18.92, 'd', 0.12] },
  // ---- economy & labour ----
  UNRATE: { label: 'Unemployment Rate (U-3)', unit: 'pct', dp: 1, chg: 'pp', demo: [4.1, 'm', 0.1] },
  U6RATE: { label: 'Underemployment (U-6)', unit: 'pct', dp: 1, chg: 'pp', demo: [7.9, 'm', 0.15] },
  PAYEMS: { label: 'Nonfarm Payrolls', unit: 'k', tf: 'diff', sign: true, demo: [159800, 'm', 70, 150], note: 'Jobs added last month.' },
  ICSA: { label: 'Initial Jobless Claims', unit: 'k', scale: 0.001, demo: [189, 'w', 7] },
  CCSA: { label: 'Continuing Claims', unit: 'k', scale: 0.001, demo: [1870, 'w', 22] },
  UNEMPLOY: { label: 'Unemployed Persons', unit: 'k', demo: [7068, 'm', 90] },
  CES0500000003: { label: 'Avg Hourly Earnings', unit: 'usd', demo: [38.0, 'm', 0.05, 0.12] },
  JTSJOL: { label: 'Job Openings (JOLTS)', unit: 'k', demo: [7523, 'm', 220] },
  JTSQUR: { label: 'Quit Rate (JOLTS)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.1, 'm', 0.08] },
  JTSLDR: { label: 'Layoffs Rate (JOLTS)', unit: 'pct', dp: 1, chg: 'pp', demo: [1.0, 'm', 0.05] },
  GDPC1: { label: 'Real GDP', unit: 'usdB', demo: [24665, 'q', 60, 150] },
  A191RL1Q225SBEA: { label: 'Real GDP Growth (annualised)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.1, 'q', 1.1] },
  INDPRO: { label: 'Industrial Production', unit: 'num', dp: 1, demo: [102.2, 'm', 0.4] },
  DGORDER: { label: 'Durable Goods Orders', unit: 'usdB', scale: 0.001, demo: [347, 'm', 6] },
  RSAFS: { label: 'Retail Sales', unit: 'usdB', scale: 0.001, demo: [748, 'm', 3, 1.8] },
  CSUSHPISA: { label: 'Case-Shiller Home Prices', unit: 'num', dp: 1, demo: [334.8, 'm', 0.6, 0.6] },
  HOUST: { label: 'Housing Starts', unit: 'k', demo: [1309, 'm', 70] },
  PERMIT: { label: 'Building Permits', unit: 'k', demo: [1297, 'm', 50] },
  UMCSENT: { label: 'Consumer Sentiment (UMich)', unit: 'num', dp: 1, demo: [48.0, 'm', 2.2] },
  PSAVERT: { label: 'Personal Savings Rate', unit: 'pct', dp: 1, chg: 'pp', demo: [4.1, 'm', 0.3] },
  RECPROUSM156N: { label: 'Recession Probability', unit: 'pct', dp: 1, chg: 'pp', demo: [0.4, 'm', 0.4] },
  CFNAI: { label: 'Chicago Fed National Activity', unit: 'num', dp: 2, demo: [-0.06, 'm', 0.18], note: 'Above zero = the economy growing faster than trend.' },
  // ---- inflation ----
  CPIAUCSL: { label: 'CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [324.1, 'm', 0.25, 0.85] },
  CPILFESL: { label: 'Core CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [330.5, 'm', 0.2, 0.82] },
  PCEPI: { label: 'PCE Prices (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [127.1, 'm', 0.08, 0.27] },
  PCEPILFE: { label: 'Core PCE (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [126.4, 'm', 0.07, 0.29], note: 'The Fed’s preferred inflation gauge; its target is 2%.' },
  PPIFIS: { label: 'PPI Final Demand (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [151.2, 'm', 0.35, 0.3] },
  PPIACO: { label: 'PPI All Commodities (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [262.4, 'm', 1.6, 2.3] },
  CORESTICKM159SFRBATL: { label: 'Sticky-Price CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [3.6, 'm', 0.08] },
  CUSR0000SAH1: { label: 'Shelter CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [418.2, 'm', 0.3, 1.25] },
  IR: { label: 'Import Prices (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [142.1, 'm', 0.5, 0.15] },
  MICH: { label: 'Inflation Expectations 1Y (UMich)', unit: 'pct', dp: 1, chg: 'pp', demo: [4.4, 'm', 0.25] },
  EXPINF1YR: { label: 'Expected Inflation 1Y (Cleveland Fed)', unit: 'pct', chg: 'pp', demo: [2.61, 'm', 0.08] },
  EXPINF10YR: { label: 'Expected Inflation 10Y (Cleveland Fed)', unit: 'pct', chg: 'pp', demo: [2.38, 'm', 0.04] },
  // ---- international (OECD long rates via FRED, monthly) ----
  IRLTLT01DEM156N: { label: 'Germany 10Y Bund', unit: 'pct', chg: 'bps', demo: [3.42, 'm', 0.08] },
  IRLTLT01JPM156N: { label: 'Japan 10Y JGB', unit: 'pct', chg: 'bps', demo: [2.75, 'm', 0.07] },
  IRLTLT01GBM156N: { label: 'UK 10Y Gilt', unit: 'pct', chg: 'bps', demo: [5.34, 'm', 0.09] },
  IRLTLT01EZM156N: { label: 'Euro Area 10Y', unit: 'pct', chg: 'bps', demo: [3.22, 'm', 0.08] },
  IRLTLT01FRM156N: { label: 'France 10Y OAT', unit: 'pct', chg: 'bps', demo: [3.91, 'm', 0.08] },
  IRLTLT01ITM156N: { label: 'Italy 10Y BTP', unit: 'pct', chg: 'bps', demo: [4.38, 'm', 0.1] },
  IRLTLT01CAM156N: { label: 'Canada 10Y', unit: 'pct', chg: 'bps', demo: [3.71, 'm', 0.09] },
  IRLTLT01AUM156N: { label: 'Australia 10Y', unit: 'pct', chg: 'bps', demo: [4.86, 'm', 0.1] },
  IRLTLT01NZM156N: { label: 'New Zealand 10Y', unit: 'pct', chg: 'bps', demo: [4.71, 'm', 0.1] },
  IRLTLT01CHM156N: { label: 'Switzerland 10Y', unit: 'pct', chg: 'bps', demo: [0.62, 'm', 0.06] },
  // ---- G10 screener cells ----
  LRHUTTTTCAM156S: { label: 'Canada unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [6.7, 'm', 0.1] },
  LRHUTTTTDEM156S: { label: 'Germany unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [4.1, 'm', 0.05] },
  LRHUTTTTGBM156S: { label: 'UK unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [4.7, 'm', 0.1] },
  LRHUTTTTJPM156S: { label: 'Japan unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [2.4, 'm', 0.05] },
  LRHUTTTTAUM156S: { label: 'Australia unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [4.7, 'm', 0.1] },
  LRHUTTTTNZQ156S: { label: 'New Zealand unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [5.7, 'q', 0.15] },
  LRHUTTTTCHQ156S: { label: 'Switzerland unemployment', unit: 'pct', dp: 1, chg: 'pp', demo: [4.6, 'q', 0.1] },
  CPALTT01CAM659N: { label: 'Canada CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.4, 'm', 0.2] },
  CP0000EZ19M086NEST: { label: 'Euro area HICP (YoY)', unit: 'pct', dp: 1, chg: 'pp', tf: 'yoy', demo: [128.9, 'm', 0.2, 0.2] },
  CPALTT01DEM659N: { label: 'Germany CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.0, 'm', 0.2] },
  CPALTT01GBM659N: { label: 'UK CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [3.6, 'm', 0.2] },
  CPALTT01JPM659N: { label: 'Japan CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.9, 'm', 0.2] },
  CPALTT01AUQ659N: { label: 'Australia CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.8, 'q', 0.25] },
  CPALTT01NZQ659N: { label: 'New Zealand CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [2.5, 'q', 0.25] },
  CPALTT01CHM659N: { label: 'Switzerland CPI (YoY)', unit: 'pct', dp: 1, chg: 'pp', demo: [0.3, 'm', 0.15] },
  IRSTCI01CAM156N: { label: 'Canada policy rate', unit: 'pct', chg: 'pp', demo: [2.27, 'm', 0.03] },
  ECBDFR: { label: 'ECB deposit rate', unit: 'pct', chg: 'pp', demo: [2.0, 'd', 0] },
  IUDSOIA: { label: 'UK SONIA', unit: 'pct', chg: 'pp', demo: [3.97, 'd', 0.004] },
  IRSTCI01GBM156N: { label: 'UK policy rate', unit: 'pct', chg: 'pp', demo: [4.0, 'm', 0.02] },
  IRSTCI01JPM156N: { label: 'Japan policy rate', unit: 'pct', chg: 'pp', demo: [1.23, 'm', 0.04] },
  IRSTCI01AUM156N: { label: 'Australia policy rate', unit: 'pct', chg: 'pp', demo: [4.6, 'm', 0.05] },
  IRSTCI01NZM156N: { label: 'New Zealand policy rate', unit: 'pct', chg: 'pp', demo: [3.25, 'm', 0.05] },
  IRSTCI01CHM156N: { label: 'Switzerland policy rate', unit: 'pct', chg: 'pp', demo: [-0.04, 'm', 0.02] },
  // ---- New York Fed primary dealer positions ($B) ----
  'PDPOSGST-TOT': { src: 'pd', cat: 'Treasuries', label: 'Treasury Total Net', unit: 'usdB', demo: [456, 'w', 9] },
  'PDPOSGS-B': { src: 'pd', cat: 'Treasuries', label: 'Treasury Bills', unit: 'usdB', demo: [97, 'w', 4] },
  'PDPOSGSC-L2': { src: 'pd', cat: 'Treasuries', label: 'Coupons ≤ 2Y', unit: 'usdB', demo: [72, 'w', 4] },
  'PDPOSGSC-G2L3': { src: 'pd', cat: 'Treasuries', label: 'Coupons 2Y–3Y', unit: 'usdB', demo: [41, 'w', 3] },
  'PDPOSGSC-G3L6': { src: 'pd', cat: 'Treasuries', label: 'Coupons 3Y–6Y', unit: 'usdB', demo: [88, 'w', 4] },
  'PDPOSGSC-G6L7': { src: 'pd', cat: 'Treasuries', label: 'Coupons 6Y–7Y', unit: 'usdB', demo: [19, 'w', 2] },
  'PDPOSGSC-G7L11': { src: 'pd', cat: 'Treasuries', label: 'Coupons 7Y–11Y', unit: 'usdB', demo: [37, 'w', 3] },
  'PDPOSGSC-G11L21': { src: 'pd', cat: 'Treasuries', label: 'Coupons 11Y–21Y', unit: 'usdB', demo: [24, 'w', 2] },
  'PDPOSGSC-G21': { src: 'pd', cat: 'Treasuries', label: 'Coupons > 21Y', unit: 'usdB', demo: [29, 'w', 2] },
  'PDPOSGS-BFRN': { src: 'pd', cat: 'Treasuries', label: 'Floating Rate Notes', unit: 'usdB', demo: [6, 'w', 1] },
  'PDPOSTIPS-G6L11': { src: 'pd', cat: 'TIPS', label: 'TIPS 6Y–11Y', unit: 'usdB', demo: [3, 'w', 0.5] },
  'PDPOSMBS-TOT': { src: 'pd', cat: 'Agency MBS', label: 'Agency MBS Total', unit: 'usdB', demo: [108, 'w', 4] },
  'PDPOSFGS-C': { src: 'pd', cat: 'Agency', label: 'Agency Coupons (ex-MBS)', unit: 'usdB', demo: [9, 'w', 1] },
  'PDPOSCS-TOT': { src: 'pd', cat: 'Corporate', label: 'Corporate Total', unit: 'usdB', demo: [19, 'w', 2] },
  'PDPOSCSCP': { src: 'pd', cat: 'Corporate', label: 'Commercial Paper', unit: 'usdB', demo: [6, 'w', 1] },
  'PDPOSABS-TOT': { src: 'pd', cat: 'ABS', label: 'Asset-Backed Total', unit: 'usdB', demo: [8, 'w', 0.8] },
  'PDPOSSMGO-TOT': { src: 'pd', cat: 'Munis', label: 'State & Municipal Total', unit: 'usdB', demo: [11, 'w', 0.8] },
};

/** The pages built from these series: groups of cards. */
export const SERIES_PAGES = {
  rates: {
    title: 'Fixed Income & Rates', src: 'FRED', refresh: 'Daily',
    desc: 'Treasury yields along the curve, the curve’s slope, real yields and the inflation the bond market is pricing.',
    groups: [
      { title: 'Treasury yields', ids: ['DGS3MO', 'DGS1', 'DGS2', 'DGS5', 'DGS10', 'DGS20', 'DGS30'] },
      { title: 'Curve', ids: ['T10Y2Y', 'T10Y3M', 'MORTGAGE30US'] },
      { title: 'Real yields (TIPS)', ids: ['DFII5', 'DFII10', 'DFII30'] },
      { title: 'Inflation priced in', ids: ['T5YIE', 'T10YIE', 'T5YIFR'] },
    ],
    curve: true,
  },
  monetary: {
    title: 'Monetary Policy', src: 'FRED', refresh: 'Mixed',
    desc: 'The Fed’s balance sheet, the plumbing that moves liquidity in and out of markets, the money supply and policy rates.',
    groups: [
      { title: 'Policy rates', ids: ['DFEDTARU', 'DFF', 'SOFR'] },
      { title: 'Balance sheet & liquidity', ids: ['NETLIQ', 'WALCL', 'WRESBAL', 'RRPONTSYD', 'WTREGEN'] },
      { title: 'Money supply', ids: ['BOGMBASE', 'M1SL', 'M2SL', 'M2V'] },
    ],
  },
  dealers: {
    title: 'Primary Dealer Statistics', src: 'NY Fed', refresh: 'Weekly · Thu', pd: true,
    desc: 'Net positions of the primary dealers — the banks that make markets in Treasuries — across Treasuries, TIPS, agency MBS, corporates, ABS and munis. Released Thursdays at 4:15 PM ET, about a week behind.',
    groups: [
      { title: 'Treasuries', ids: ['PDPOSGST-TOT', 'PDPOSGS-B', 'PDPOSGSC-L2', 'PDPOSGSC-G2L3', 'PDPOSGSC-G3L6', 'PDPOSGSC-G6L7', 'PDPOSGSC-G7L11', 'PDPOSGSC-G11L21', 'PDPOSGSC-G21', 'PDPOSGS-BFRN'] },
      { title: 'TIPS, agencies & MBS', ids: ['PDPOSTIPS-G6L11', 'PDPOSFGS-C', 'PDPOSMBS-TOT'] },
      { title: 'Credit', ids: ['PDPOSCS-TOT', 'PDPOSCSCP', 'PDPOSABS-TOT', 'PDPOSSMGO-TOT'] },
    ],
  },
  credit: {
    title: 'Credit & Markets', src: 'FRED', refresh: 'Mixed',
    desc: 'Credit spreads, stress and financial-conditions gauges, bank lending and delinquencies, and the markets that react first.',
    groups: [
      { title: 'Credit spreads', ids: ['BAMLH0A0HYM2', 'BAMLC0A0CM', 'BAMLH0A3HYC'] },
      { title: 'Stress & conditions', ids: ['STLFSI4', 'NFCI', 'ANFCI', 'VIXCLS'] },
      { title: 'Banks', ids: ['TOTLL', 'DPSACBW027SBOG', 'CCLACBW027SBOG'] },
      { title: 'Delinquencies', ids: ['DRBLACBS', 'DRSFRMACBS', 'DRCCLACBS'] },
      { title: 'Markets', ids: ['SP500', 'NASDAQCOM', 'DJIA', 'DCOILWTICO', 'DCOILBRENTEU', 'DHHNGSP', 'PCOPPUSDM', 'DTWEXBGS', 'DTWEXEMEGS'] },
    ],
  },
  economy: {
    title: 'Economy & Labor', src: 'FRED', refresh: 'Monthly',
    desc: 'Jobs, growth, the consumer and housing — the data the Fed and the market trade on.',
    groups: [
      { title: 'Labor market', ids: ['UNRATE', 'U6RATE', 'PAYEMS', 'ICSA', 'CCSA', 'UNEMPLOY', 'CES0500000003', 'JTSJOL', 'JTSQUR', 'JTSLDR'] },
      { title: 'Growth & activity', ids: ['A191RL1Q225SBEA', 'GDPC1', 'CFNAI', 'INDPRO', 'DGORDER', 'RECPROUSM156N'] },
      { title: 'Consumer', ids: ['RSAFS', 'UMCSENT', 'PSAVERT'] },
      { title: 'Housing', ids: ['CSUSHPISA', 'HOUST', 'PERMIT'] },
    ],
  },
  inflation: {
    title: 'Inflation', src: 'FRED', refresh: 'Monthly',
    desc: 'Consumer and producer prices, the sticky parts, and what households and markets expect next. Year-on-year unless noted.',
    groups: [
      { title: 'Consumer prices', ids: ['CPIAUCSL', 'CPILFESL', 'PCEPI', 'PCEPILFE', 'CORESTICKM159SFRBATL', 'CUSR0000SAH1'] },
      { title: 'Pipeline', ids: ['PPIFIS', 'PPIACO', 'IR'] },
      { title: 'Expectations', ids: ['MICH', 'EXPINF1YR', 'EXPINF10YR', 'T5YIE', 'T5YIFR'] },
    ],
    target: 2,
  },
  international: {
    title: 'International', src: 'FRED', refresh: 'Mixed',
    desc: 'Foreign 10-year government yields (OECD via FRED, monthly) and the dollar against the majors (daily).',
    groups: [
      { title: '10-year government yields', ids: ['DGS10', 'IRLTLT01DEM156N', 'IRLTLT01FRM156N', 'IRLTLT01ITM156N', 'IRLTLT01EZM156N', 'IRLTLT01GBM156N', 'IRLTLT01JPM156N', 'IRLTLT01CAM156N', 'IRLTLT01AUM156N'] },
      { title: 'Currencies', ids: ['DEXUSEU', 'DEXUSUK', 'DEXJPUS', 'DEXSZUS', 'DEXCAUS', 'DEXUSAL', 'DEXUSNZ', 'DEXCHUS', 'DEXMXUS', 'DTWEXAFEGS'] },
    ],
  },
};

/** Groups for picking a series in the Comparator and Watch List. */
export const PICK_GROUPS = [
  { title: 'Rates', ids: ['DGS2', 'DGS10', 'DGS30', 'T10Y2Y', 'DFII10', 'T10YIE', 'DFF', 'MORTGAGE30US'] },
  { title: 'Equities', ids: ['SP500', 'NASDAQCOM', 'NASDAQ100', 'DJIA'] },
  { title: 'Credit & volatility', ids: ['BAMLH0A0HYM2', 'BAMLC0A0CM', 'VIXCLS', 'STLFSI4', 'NFCI'] },
  { title: 'FX & dollar', ids: ['DTWEXBGS', 'DEXUSEU', 'DEXUSUK', 'DEXJPUS', 'DEXCAUS', 'DEXUSAL'] },
  { title: 'Liquidity', ids: ['NETLIQ', 'WALCL', 'M2SL', 'RRPONTSYD', 'WTREGEN', 'WRESBAL'] },
  { title: 'Inflation', ids: ['CPIAUCSL', 'CPILFESL', 'PCEPILFE', 'PPIFIS', 'MICH'] },
  { title: 'Economy', ids: ['UNRATE', 'PAYEMS', 'ICSA', 'CFNAI', 'INDPRO', 'RSAFS', 'UMCSENT'] },
  { title: 'Commodities', ids: ['DCOILWTICO', 'DCOILBRENTEU', 'DHHNGSP', 'PCOPPUSDM'] },
];

export const RANGES = [
  { value: '3M', label: '3M', days: 92 }, { value: '6M', label: '6M', days: 183 }, { value: '1Y', label: '1Y', days: 366 },
  { value: '2Y', label: '2Y', days: 731 }, { value: '5Y', label: '5Y', days: 1827 }, { value: '10Y', label: '10Y', days: 3653 }, { value: 'MAX', label: 'MAX', days: 0 },
];
export const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
export const rangeFrom = (r, now = Date.now()) => { const d = RANGES.find((x) => x.value === r)?.days; return d ? isoDay(now - d * DAY) : null; };

export const seriesDef = (id) => SERIES[id] || (id.startsWith('cot:') ? { label: id.slice(4), unit: 'num', dp: 0 } : { label: id, unit: 'num', dp: 2 });

// ---------- maths ----------
/** value on or before a date (obs sorted ascending) */
export function valueAt(obs, date) {
  let lo = 0, hi = obs.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (obs[m][0] <= date) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans < 0 ? null : obs[ans][1];
}
/** Currencies a comparison can be priced in: FRED's rate, and whether it is quoted as dollars for one unit. */
export const PRICE_IN = { EUR: ['DEXUSEU', true], GBP: ['DEXUSUK', true], JPY: ['DEXJPUS', false], CHF: ['DEXSZUS', false], CAD: ['DEXCAUS', false], AUD: ['DEXUSAL', true], NZD: ['DEXUSNZ', true], CNY: ['DEXCHUS', false] };
/** Counted in dollars: prices, dollar amounts and US share indexes. Rates, spreads, counts and exchange rates are not. */
export const inDollars = (id) => ['SP500', 'NASDAQCOM', 'NASDAQ100', 'DJIA'].includes(id) || ['usd', 'usdB'].includes(SERIES[id]?.unit);
/** Dollar figures in another currency, each at that day's rate or the last one from the week before. Days without one are left out. */
export function priceIn(obs, fx, perUnit) {
  let i = -1;
  return obs.flatMap(([d, v]) => {
    while (i + 1 < fx.length && fx[i + 1][0] <= d) i++;
    return i >= 0 && Date.parse(d) - Date.parse(fx[i][0]) <= 7 * DAY && fx[i][1] > 0 ? [[d, perUnit ? v / fx[i][1] : v * fx[i][1]]] : [];
  });
}
const shiftDay = (date, days) => isoDay(Date.parse(`${date}T00:00:00Z`) + days * DAY);

/** apply a series' scale and transform to raw [[date, value]] */
export function transform(def, raw) {
  if (!raw?.length) return [];
  const s = def.scale || 1;
  let obs = s === 1 ? raw : raw.map(([d, v]) => [d, v * s]);
  if (def.tf === 'yoy') {
    obs = obs.map(([d, v]) => { const p = valueAt(obs, shiftDay(d, -365)); return p ? [d, (v / p - 1) * 100] : null; }).filter((r) => r && Date.parse(r[0]) - Date.parse(obs[0][0]) >= 360 * DAY);
  } else if (def.tf === 'diff') {
    obs = obs.slice(1).map(([d, v], i) => [d, v - obs[i][1]]);
  }
  return obs;
}

/** combine several series with fn on each date of the first (others as of that date) */
export function derive(fn, lists) {
  const [first, ...rest] = lists;
  if (!first?.length || rest.some((l) => !l?.length)) return [];
  return first.map(([d, v]) => { const o = rest.map((l) => valueAt(l, d)); return o.some((x) => x == null) ? null : [d, fn(v, ...o)]; }).filter(Boolean);
}

/** median days between observations → 'd' | 'w' | 'm' | 'q' */
export function freqOf(obs) {
  if (!obs || obs.length < 3) return 'd';
  const tail = obs.slice(-8);
  const gaps = tail.slice(1).map((r, i) => (Date.parse(r[0]) - Date.parse(tail[i][0])) / DAY).sort((a, b) => a - b);
  const g = gaps[Math.floor(gaps.length / 2)];
  return g <= 3 ? 'd' : g <= 9 ? 'w' : g <= 40 ? 'm' : 'q';
}
export const FREQ_LABEL = { d: 'Daily', w: 'Weekly', m: 'Monthly', q: 'Quarterly' };

/** latest value, the change over the natural window (1 month for daily/weekly series, the previous print otherwise) */
export function stats(obs) {
  if (!obs?.length) return null;
  const [date, v] = obs[obs.length - 1];
  const f = freqOf(obs);
  let prev, window;
  if (f === 'd' || f === 'w') { prev = valueAt(obs, shiftDay(date, f === 'w' ? -28 : -30)); window = f === 'w' ? '4W' : '1M'; } else { prev = obs.length > 1 ? obs[obs.length - 2][1] : null; window = 'prev'; }
  const yearAgo = shiftDay(date, -365);
  const yr = obs.filter((r) => r[0] >= yearAgo).map((r) => r[1]);
  const lo = Math.min(...yr), hi = Math.max(...yr);
  return { date, v, prev, chg: prev == null ? null : v - prev, window, freq: f, lo, hi, pos: hi > lo ? (v - lo) / (hi - lo) : 0.5 };
}

// ---------- formatting ----------
const nf = (n, dp) => n.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
export function fmtValue(def, v, { sign = false } = {}) {
  if (v == null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const out = fmtAbs(def, a);
  const zero = !/[1-9]/.test(out);
  const sg = zero ? '' : (sign || def.sign) && v > 0 ? '+' : v < 0 ? '−' : '';
  return sg + out;
}
function fmtAbs(def, a) {
  const sg = '';
  switch (def.unit) {
    case 'pct': return `${sg}${nf(a, def.dp ?? 2)}%`;
    case 'usdB': return `${sg}$${nf(a, a < 10 ? 1 : 0)}B`;
    case 'usd': return `${sg}$${nf(a, def.dp ?? 2)}`;
    case 'k': return `${sg}${nf(a, 0)}K`;
    default: return `${sg}${nf(a, def.dp ?? 2)}`;
  }
}
export function fmtChange(def, d) {
  if (d == null || !Number.isFinite(d)) return '—';
  if (def.chg === 'bps') { const b = Math.round(d * 100); return `${b > 0 ? '+' : b < 0 ? '−' : '+'}${Math.abs(b)} bps`; }
  if (def.chg === 'pp') { const dp = def.dp ?? 2, r = Math.round(d * 10 ** dp) / 10 ** dp; return `${r < 0 ? '−' : '+'}${nf(Math.abs(r), dp)} pp`; }
  return fmtValue({ ...def, sign: true }, d, { sign: true }).replace(/^(?=[\d$])/, '+');
}
/** axis tick: short form */
export function fmtTick(def, v) {
  if (!Number.isFinite(v)) return '';
  const a = Math.abs(v);
  if (def.unit === 'pct') return `${v.toFixed(a < 10 ? 2 : 1)}%`;
  if (def.unit === 'usdB') return a >= 1000 ? `$${(v / 1000).toFixed(1)}T` : `$${v.toFixed(0)}B`;
  if (def.unit === 'k') return a >= 1000 ? `${(v / 1000).toFixed(1)}M` : `${v.toFixed(0)}K`;
  if (def.unit === 'usd') return `$${v.toFixed(a < 10 ? 2 : a < 100 ? 1 : 0)}`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(a < 10 ? (def.dp ?? 2) : a < 100 ? 1 : 0);
}

// ---------- loading ----------
/** all raw ids a list of (possibly derived) ids needs */
export function rawIds(ids) {
  const out = new Set();
  for (const id of ids) { const d = SERIES[id]; if (d?.derive) d.derive.forEach((x) => out.add(x)); else out.add(id); }
  return [...out];
}

// ---------- correlation ----------
/** Prices move in percent; a yield, a spread or a score moves in points. */
const inPoints = (def, vals) => def?.unit === 'pct' || vals.some((v) => !(v > 0));
/** Two series on the dates both have a figure → { dates, a, b, gaps }: each one's move since the last shared date.
 *  A day only one of them traded is skipped, never counted as no move; `gaps` counts moves that span such days. */
export function pairReturns(x, y, dx, dy) {
  const m = new Map(y || []);
  const rows = (x || []).filter(([d]) => m.has(d)).map(([d, v]) => [d, v, m.get(d)]);
  const px = inPoints(dx, rows.map((r) => r[1])), py = inPoints(dy, rows.map((r) => r[2]));
  const steps = rows.slice(1).map((r, i) => (Date.parse(r[0]) - Date.parse(rows[i][0])) / DAY).sort((p, q) => p - q);
  const usual = steps[Math.floor(steps.length / 2)] || 1;
  const out = { dates: [], a: [], b: [], wide: [] };
  for (let i = 1; i < rows.length; i++) {
    const [d, a1, b1] = rows[i], [d0, a0, b0] = rows[i - 1];
    out.dates.push(d);
    out.a.push(px ? a1 - a0 : Math.log(a1 / a0));
    out.b.push(py ? b1 - b0 : Math.log(b1 / b0));
    out.wide.push((Date.parse(d) - Date.parse(d0)) / DAY > (usual <= 1 ? 4 : usual * 1.6));
  }
  return out;
}
export const MIN_PAIRS = 20;
/** Pearson correlation, or null when there are too few pairs (or one side never moved) to say anything. */
export function pearson(a, b, min = 3) {
  const n = Math.min(a.length, b.length);
  if (n < min) return null;
  let ma = 0, mb = 0;
  for (let k = 0; k < n; k++) { ma += a[k]; mb += b[k]; }
  ma /= n; mb /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let k = 0; k < n; k++) { const x = a[k] - ma, y = b[k] - mb; sxy += x * y; sxx += x * x; syy += y * y; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
/** The range the true correlation is likely in (95%), given how many pairs were counted. */
export function corrRange(r, n) {
  if (r == null || n < 5) return null;
  const z = Math.atanh(Math.max(-0.9999, Math.min(0.9999, r))), e = 1.96 / Math.sqrt(n - 3);
  return [Math.tanh(z - e), Math.tanh(z + e)];
}
/** Every pair over its own last `n` shared days: { m: [[r]], n: [[pairs counted]], end } */
export function correlationMatrix(lists, n, defs = []) {
  const m = lists.map(() => []), counts = lists.map(() => []);
  let end = null;
  for (let i = 0; i < lists.length; i++) {
    m[i][i] = 1; counts[i][i] = Math.min(n, Math.max(0, lists[i].length - 1));
    for (let j = i + 1; j < lists.length; j++) {
      const p = pairReturns(lists[i], lists[j], defs[i], defs[j]);
      const a = p.a.slice(-n), b = p.b.slice(-n);
      m[i][j] = m[j][i] = pearson(a, b, MIN_PAIRS);
      counts[i][j] = counts[j][i] = a.length;
      const e = p.dates[p.dates.length - 1];
      if (e && (!end || e > end)) end = e;
    }
  }
  return { m, n: counts, end };
}
/** rolling correlation of two series' moves: [[date, r], …] */
export function rollingCorrelation(a, b, n, da, db) {
  const p = pairReturns(a, b, da, db);
  const out = [];
  for (let k = n; k <= p.dates.length; k++) { const r = pearson(p.a.slice(k - n, k), p.b.slice(k - n, k)); if (r != null) out.push([p.dates[k - 1], r]); }
  return out;
}
/** How steady a pair is: separate (not overlapping) windows, and calm days against days the VIX closed at `line` or more. */
export function pairStudy(a, b, n, da, db, vix = [], line = 25) {
  const p = pairReturns(a, b, da, db);
  const blocks = [];
  for (let k = p.dates.length; k - n >= 0; k -= n) blocks.unshift({ from: p.dates[k - n], to: p.dates[k - 1], r: pearson(p.a.slice(k - n, k), p.b.slice(k - n, k)) });
  const v = new Map(vix), pick = (test) => { const ix = p.dates.map((d, i) => (v.has(d) && test(v.get(d)) ? i : -1)).filter((i) => i >= 0); const x = ix.map((i) => p.a[i]), y = ix.map((i) => p.b[i]); return { n: ix.length, r: pearson(x, y, MIN_PAIRS) }; };
  return { blocks, stress: pick((x) => x >= line), calm: pick((x) => x < line), wide: p.wide.slice(-n).filter(Boolean).length, from: p.dates[Math.max(0, p.dates.length - n)] || null, line };
}

// ---------- comparing on the same footing ----------
/** The first date every series has a figure on or before: rebasing anywhere earlier would compare different starts. */
export const commonStart = (lists) => lists.map((l) => l?.[0]?.[0]).filter(Boolean).sort().pop() || null;
/** Average by calendar month, finished months only, dated the first (how the OECD's monthly series are built). */
export function monthly(obs) {
  const by = new Map();
  for (const [d, v] of obs || []) { const k = d.slice(0, 7); const x = by.get(k) || { s: 0, n: 0 }; x.s += v; x.n++; by.set(k, x); }
  const keys = [...by.keys()].sort();
  const last = obs?.length && freqOf(obs) !== 'm' && freqOf(obs) !== 'q' ? obs[obs.length - 1][0] : null;
  const open = last && new Date(Date.parse(last) + 4 * DAY).toISOString().slice(0, 7) === last.slice(0, 7) ? last.slice(0, 7) : null; // the month still running
  return keys.filter((k) => k !== open).map((k) => [`${k}-01`, by.get(k).s / by.get(k).n]);
}
/** One series minus another, only on periods both have. Different frequencies meet at monthly averages. */
export function difference(a, b) {
  const slow = (o) => ['m', 'q'].includes(freqOf(o));
  if (slow(a) !== slow(b)) { a = monthly(a); b = monthly(b); }
  const m = new Map(b);
  return a.filter(([d]) => m.has(d)).map(([d, v]) => [d, v - m.get(d)]);
}
/** Net positions dated by when the CFTC published them, so a line never shows a report before anyone could read it. */
export const cotLine = (rows, published = {}, byRelease = true) => (rows || []).map((r) => [byRelease ? published[r[0]] || r[0] : r[0], r[2] - r[3]]).filter((r, i, all) => !all[i + 1] || all[i + 1][0] !== r[0]);

/** Series ready for a page from the server's answer; with `asOf` (ms), as they stood then. */
export function buildSeries(ids, got, { from = null, known = null } = {}) {
  const cut = (obs) => (from ? obs.filter((r) => r[0] >= from) : obs);
  const raw = (x) => (known ? known(x, got[x]) : got[x]?.obs);
  const out = {};
  for (const id of ids) {
    const def = seriesDef(id);
    const src = def.derive || [id];
    const obs = def.derive ? derive(def.fn, src.map((x) => transform(seriesDef(x), raw(x)))) : transform(def, raw(id));
    out[id] = { id, def, obs, view: cut(obs), error: src.map((x) => got[x]?.error).find(Boolean) || null, pending: src.some((x) => got[x]?.pending) };
  }
  return out;
}

// which way is "better" for colouring changes (others stay neutral)
const GOOD_UP = new Set(['SP500', 'NASDAQCOM', 'NASDAQ100', 'DJIA', 'PAYEMS', 'JTSJOL', 'GDPC1', 'A191RL1Q225SBEA', 'INDPRO', 'DGORDER', 'RSAFS', 'HOUST', 'PERMIT', 'UMCSENT', 'CFNAI', 'NETLIQ', 'WRESBAL', 'TOTLL', 'PCOPPUSDM']);
const GOOD_DOWN = new Set(['BAMLH0A0HYM2', 'BAMLC0A0CM', 'BAMLH0A3HYC', 'VIXCLS', 'STLFSI4', 'NFCI', 'ANFCI', 'UNRATE', 'U6RATE', 'ICSA', 'CCSA', 'UNEMPLOY', 'JTSLDR', 'DRBLACBS', 'DRSFRMACBS', 'DRCCLACBS', 'RECPROUSM156N', 'CPIAUCSL', 'CPILFESL', 'PCEPI', 'PCEPILFE', 'PPIFIS', 'PPIACO', 'CORESTICKM159SFRBATL', 'CUSR0000SAH1', 'MICH', 'EXPINF1YR']);
/** 'pos' | 'neg' | '' for a change in a series */
export const toneOf = (id, d) => (!d || !Number.isFinite(d) || (SERIES[id]?.chg === 'pp' && Math.abs(d) < 0.5 * 10 ** -(SERIES[id].dp ?? 2)) ? '' : GOOD_UP.has(id) ? (d > 0 ? 'pos' : 'neg') : GOOD_DOWN.has(id) ? (d < 0 ? 'pos' : 'neg') : '');
