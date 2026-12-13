import test from 'node:test';
import assert from 'node:assert/strict';
import { rootOf, yahooSymbol } from '../candles.js';

test('futures use Yahoo continuous contracts', () => {
  for (const [sym, y] of [['ESZ6', 'ES=F'], ['MNQH27', 'MNQ=F'], ['MNQ 12-25', 'MNQ=F'], ['ES.FUT', 'ES=F'], ['NQ1!', 'NQ=F'], ['/ES', 'ES=F'], ['/MNQZ25', 'MNQ=F'], ['MES', 'MES=F'], ['6EZ5', '6E=F'], ['CLF27', 'CL=F']]) assert.equal(yahooSymbol(sym), y, sym);
});

test('stocks and ETFs use the plain ticker (not "=F")', () => {
  for (const [sym, y] of [['QQQM', 'QQQM'], ['AAPL', 'AAPL'], ['SPY', 'SPY'], ['NVDA', 'NVDA'], ['BRK.B', 'BRK-B'], ['ESPR', 'ESPR'], ['GCO', 'GCO'], ['SILJ', 'SILJ'], [' tsla ', 'TSLA']]) assert.equal(yahooSymbol(sym), y, sym);
});

test('a stock that starts like a futures root keeps its own name', () => {
  assert.equal(rootOf('ESPR'), 'ESPR');
  assert.equal(rootOf('SILJ'), 'SILJ');
  assert.equal(rootOf('QQQM'), 'QQQM');
  assert.equal(rootOf('ESZ6'), 'ES');
});

test('crypto and forex map to Yahoo pairs', () => {
  assert.equal(yahooSymbol('BTCUSD'), 'BTC-USD');
  assert.equal(yahooSymbol('ETH-USDT'), 'ETH-USD');
  assert.equal(yahooSymbol('EURUSD'), 'EURUSD=X');
  assert.equal(yahooSymbol('EUR/USD'), 'EURUSD=X');
});
