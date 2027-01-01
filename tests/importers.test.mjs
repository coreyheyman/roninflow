import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detect, convert, toIso, toNumber } from '../src/lib/importers.js';
import { parseCsv } from '../src/lib/stats.js';

const table = (csv, delim = ',') => [{ name: 't', rows: parseCsv(csv, delim) }];

test('numbers and dates in common export formats', () => {
  assert.equal(toNumber('$1,234.50'), 1234.5);
  assert.equal(toNumber('(45.70)'), -45.7);
  assert.equal(toIso('2026-11-10 09:31:05'), '2026-11-10T09:31:05');
  assert.equal(toIso('11/10/2026 9:31:05 AM'), '2026-11-10T09:31:05');
});

test('fills export is detected and paired into a trade', () => {
  const t = table('Account,Time,Instrument,Action,Quantity,Price,Commission\nSIM1,2026-11-10 09:30:00,MESZ6,Buy,2,6000.25,0.62\nSIM1,2026-11-10 09:35:00,MESZ6,Sell,2,6002.25,0.62\n');
  const d = detect(t);
  assert.ok(d.ok);
  assert.equal(d.mode, 'fills');
  const r = convert(t[d.table].rows, { mode: d.mode, map: d.map, headerRow: d.headerRow });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].symbol, 'MES');
  assert.equal(r.trades[0].pnl, 2 * 5 * 2 - 1.24); // 2 points × $5 × 2 contracts − fees
});

test('closed-trades export with P&L', () => {
  const t = table('Symbol;Side;Qty;Entry time;Exit time;Entry price;Exit price;Profit\nMNQZ6;Short;1;2026-11-10 07:42:10;2026-11-10 07:49:55;25210.5;25188.25;44.5\n', ';');
  const d = detect(t);
  assert.ok(d.ok);
  assert.equal(d.mode, 'trades');
  const r = convert(t[d.table].rows, { mode: d.mode, map: d.map, headerRow: d.headerRow, pnlIncludesFees: true });
  assert.equal(r.trades[0].direction, 'Short');
  assert.equal(r.trades[0].pnl, 44.5);
});

test('Tradovate performance CSV (buy/sell columns)', () => {
  const t = table('symbol,_priceFormat,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp\nMESZ6,-2,1,6000.25,6001.25,$5.00,11/10/2026 09:30:00,11/10/2026 09:31:00\n');
  const d = detect(t);
  assert.ok(d.ok);
  const r = convert(t[d.table].rows, { mode: d.mode, map: d.map, headerRow: d.headerRow, pnlIncludesFees: true });
  assert.equal(r.trades.length, 1);
  assert.equal(r.trades[0].direction, 'Long');
  assert.equal(r.trades[0].pnl, 5);
});

test('TradingView order history with no commissions: a per-contract fee per side comes off every trade', async () => {
  const { detect, convert } = await import('../src/lib/importers.js');
  const { fmtPx } = await import('../src/lib/stats.js');
  const rows = [
    ['Symbol', 'Side', 'Type', 'Qty', 'Limit Price', 'Stop Price', 'Fill Price', 'Status', 'Commission', 'Placing Time', 'Closing Time', 'Order ID'],
    ['CME_MINI:MNQZ2026', 'Buy', 'Market', '2', '', '', '21345.25', 'Filled', '', '2026-12-03 06:30:00', '2026-12-03 06:31:05', '1'],
    ['CME_MINI:MNQZ2026', 'Sell', 'Limit', '2', '21355.75', '', '21355.75', 'Filled', '', '2026-12-03 06:30:01', '2026-12-03 06:40:10', '2'],
    ['CME_MINI:MNQZ2026', 'Sell', 'Stop', '2', '', '21330.00', '', 'Cancelled', '', '2026-12-03 06:30:01', '2026-12-03 06:40:10', '3'],
  ];
  const d = detect([{ rows }]);
  assert.equal(d.mode, 'fills');
  assert.equal(rows[0][d.map.time], 'Closing Time', 'matched on when it filled, not when it was placed');
  const plain = convert(rows, { ...d, feePerSide: 0 }).trades[0];
  assert.equal(plain.pnl, 42, '10.5 pts × $2 × 2 contracts, before fees');
  assert.equal(plain.entryPrice, 21345.25, 'quarter ticks kept');
  const net = convert(rows, { ...d, feePerSide: 0.62 }).trades[0];
  assert.equal(net.fees, 2.48, '$0.62 × 2 contracts × 2 sides');
  assert.equal(net.pnl, 39.52);
  assert.equal(fmtPx(81.9), '81.90');
  assert.equal(fmtPx(21345.25), '21,345.25');
  assert.equal(fmtPx(1.08455), '1.08455');
});

test('Tradovate Orders and Fills exports keep the time of day (not the date-only column, not the UTC _timestamp)', async () => {
  const { detect, convert } = await import('../src/lib/importers.js');
  const csv = (t) => t.trim().split('\n').map((l) => l.split(','));
  const orders = csv(`orderId,Account,Order ID,B/S,Contract,Product,avgPrice,filledQty,Fill Time,Status,Timestamp,Date,Quantity,Type,Avg Fill Price
9101,APEX1,9101, Buy,MNQH7,MNQ,21450.25,2,12/30/2026 09:31:05, Filled,12/30/2026 09:31:05,12/30/26,2,Market,21450.25
9102,APEX1,9102, Sell,MNQH7,MNQ,21458.75,2,12/30/2026 09:34:40, Filled,12/30/2026 09:34:40,12/30/26,2,Limit,21458.75
9103,APEX1,9103, Sell,MNQH7,MNQ,,,, Canceled,12/30/2026 09:31:06,12/30/26,2,Stop,`);
  let d = detect([{ rows: orders }]);
  let t = convert(orders, { ...d, feePerSide: 0 }).trades;
  assert.equal(t.length, 1);
  assert.equal(t[0].entry, '2026-12-30T09:31:05');
  assert.equal(t[0].exit, '2026-12-30T09:34:40');
  assert.equal(t[0].pnl, 34);
  const fills = csv(`_id,_orderId,_timestamp,_tradeDate,_action,_qty,_price,Fill ID,Order ID,Timestamp,Date,Account,B/S,Contract,Product,Quantity,Price,commission
1,9101,2026-12-30T17:31:05.123Z,2026-12-30,Buy,2,21450.25,1,9101,12/30/2026 09:31:05,12/30/26,APEX1,Buy,MNQH7,MNQ,2,21450.25,1.04
2,9102,2026-12-30T17:34:40.456Z,2026-12-30,Sell,2,21458.75,2,9102,12/30/2026 09:34:40,12/30/26,APEX1,Sell,MNQH7,MNQ,2,21458.75,1.04`);
  d = detect([{ rows: fills }]);
  t = convert(fills, { ...d, feePerSide: 0 }).trades;
  assert.equal(t.length, 1);
  assert.equal(t[0].entry, '2026-12-30T09:31:05', 'the local Timestamp, not the UTC _timestamp');
  assert.equal(t[0].fees, 2.08);
});
