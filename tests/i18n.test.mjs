import test from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, setLanguage, t } from '../src/lib/i18n.js';
import { MORE_ORDER, MORE_PHRASES } from '../src/lib/i18n-more.js';

test('Arabic has a translation for each interface phrase', () => {
  assert.equal(LANGS.find(({ code }) => code === 'ar')?.label, 'العربية');
  const index = MORE_ORDER.indexOf('ar');
  for (const [key, row] of Object.entries(MORE_PHRASES)) {
    assert.equal(row.length, MORE_ORDER.length, key);
    assert.match(row[index], /\p{Script=Arabic}/u, key);
  }
});

test('switching away from Arabic restores left-to-right text and the selected language', (ctx) => {
  const root = {};
  globalThis.document = { documentElement: root, body: {} };
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  ctx.after(() => {
    delete globalThis.document;
    delete globalThis.MutationObserver;
  });

  setLanguage('ar');
  assert.equal(root.lang, 'ar');
  assert.equal(root.dir, 'rtl');
  assert.equal(t('Dashboard'), 'لوحة التحكم');

  setLanguage('en');
  assert.equal(root.lang, 'en');
  assert.equal(root.dir, 'ltr');
  assert.equal(t('Dashboard'), 'Dashboard');
});
