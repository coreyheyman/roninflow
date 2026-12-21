// Prop firm deals: RoninFlow's affiliate links and discount codes.
//
// Fill in `url` (your affiliate link) and/or `code` (your discount / affiliate code) and `offer` (what the trader gets,
// e.g. "30% off evaluations") for each firm once you have them. A firm with neither a link nor a code is never shown
// anywhere, so leaving one empty simply leaves it out.
//
// How they're shown (and nothing more):
//   • Accounts → "Prop firm deals" tab, with the disclosure at the top
//   • one line under "Prop firm" when *adding* an account at that firm
// Never in a shared (read-only) journal, and not at all when "Prop firm deals" is off in Settings → General.
// Links are plain links: RoninFlow doesn't track clicks or send anything anywhere.

export const PARTNERS = [
  { id: 'apex', name: 'Apex Trader Funding', match: ['apex', 'apextraderfunding', 'pa-apex'], site: 'https://apextraderfunding.com', url: '', code: '', offer: '' },
  { id: 'topstep', name: 'Topstep', match: ['topstep', 'topstepx', 'express funded'], site: 'https://www.topstep.com', url: '', code: '', offer: '' },
  { id: 'mffu', name: 'MyFundedFutures', match: ['myfundedfutures', 'my funded futures', 'mffu'], site: 'https://myfundedfutures.com', url: '', code: '', offer: '' },
  { id: 'lucid', name: 'Lucid Trading', match: ['lucid', 'lucidtrading', 'lucidmaxx'], site: 'https://lucidtrading.com', url: '', code: '', offer: '' },
  { id: 'tradeify', name: 'Tradeify', match: ['tradeify'], site: 'https://tradeify.co', url: '', code: '', offer: '' },
  { id: 'alpha', name: 'Alpha Futures', match: ['alpha futures', 'alpha-futures', 'alphafutures'], site: 'https://alpha-futures.com', url: '', code: '', offer: '' },
  { id: 'tpt', name: 'Take Profit Trader', match: ['take profit trader', 'takeprofittrader', 'tpt'], site: 'https://takeprofittrader.com', url: '', code: '', offer: '' },
  { id: 'fxify', name: 'FXIFY Futures', match: ['fxify'], site: 'https://fxifyfutures.com', url: 'https://trader.fxify.com/purchasechallenge?affiliateId=9112', code: 'FXIFY99POJ6', offer: '' },
  { id: 'fundednext', name: 'FundedNext Futures', match: ['fundednext', 'funded next'], site: 'https://fundednext.com', url: 'https://fundednext.com/?fpr=RONIN', code: 'RONIN', offer: 'Up to $317 off' },
  { id: 'topone', name: 'Top One Futures', match: ['top one futures', 'toponefutures', 'top one'], site: 'https://www.toponefutures.com', url: '', code: '', offer: '' },
  { id: 'aqua', name: 'AquaFutures', match: ['aquafutures', 'aqua futures'], site: 'https://aquafutures.io', url: '', code: '', offer: '' },
  { id: 'bulenox', name: 'Bulenox', match: ['bulenox'], site: 'https://bulenox.com', url: '', code: '', offer: '' },
];

/** The disclosure, shown with every deal. */
export const DISCLOSURE = 'These are my affiliate links and codes. If you use one, I receive a commission from the firm, at no extra cost to you. It supports me and helps me keep RoninFlow maintained and free. Thank you!';

/** A firm with something to show: an affiliate link or a code. */
export const isLive = (p) => !!(p && (String(p.url || '').trim() || String(p.code || '').trim()));

/** The firms with a link or code, in list order. */
export const livePartners = (list = PARTNERS) => list.filter(isLive);

/** Whether deals may be shown at all: switched on (the default), and not a shared read-only journal. */
export const dealsOn = (settings, { viewer = false } = {}) => !viewer && settings?.partnerDeals !== false;

/** The firm an account is at: its own `firm` setting, else a guess from its name, plan or platform. */
export function firmOf(account, list = PARTNERS) {
  if (!account) return null;
  if (account.firm) return list.find((p) => p.id === account.firm) || null;
  return guessFirm([account.name, account.id, account.plan, account.broker].filter(Boolean).join(' '), list);
}

/** The firm named in some text (an account name like "APEX-50K-1234"), or null. Whole words only. */
export function guessFirm(text, list = PARTNERS) {
  const s = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  for (const p of list) for (const m of p.match) if (s.includes(` ${m.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `)) return p;
  return null;
}
