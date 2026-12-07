import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGitHubIssueUrl, collectDiagnostics, formatBugMarkdown, scrub } from '../src/lib/bugReport.js';

test('scrub redacts user home paths, query tokens, and API keys', () => {
  const dirty = 'Error at C:\\Users\\Corey\\app.js and /Users/alice/x.js?token=abc123 sk-1234567890abcdef ghp_abcdefghijklmnopqrstuvwxyz1234';
  const clean = scrub(dirty);
  assert.doesNotMatch(clean, /Corey|alice|abc123|sk-1234|ghp_abcd/);
  assert.match(clean, /<user>/);
  assert.match(clean, /<redacted>/);
});

test('buildGitHubIssueUrl pre-fills bug_report.yml fields cleanly', () => {
  const diag = collectDiagnostics({
    sysInfo: { version: '2.3.1', platform: 'win32', update: { installType: 'installer' } },
    storageMode: 'server',
    route: ['journal', 'database'],
    theme: 'dark',
    isDemo: false,
  });
  const url = new URL(buildGitHubIssueUrl({
    title: 'Palette button hidden in full screen',
    what: 'Clicking the palette button does not show the modal.',
    platform: 'ATAS',
    diag,
    includeDiag: true,
    repoUrl: 'https://github.com/coreyheyman/roninflow',
  }));
  assert.equal(url.origin + url.pathname, 'https://github.com/coreyheyman/roninflow/issues/new');
  assert.equal(url.searchParams.get('template'), 'bug_report.yml');
  assert.equal(url.searchParams.get('title'), 'Palette button hidden in full screen');
  assert.equal(url.searchParams.get('version'), '2.3.1');
  assert.equal(url.searchParams.get('install'), 'Windows installer');
  assert.equal(url.searchParams.get('platform'), 'ATAS');
  assert.match(url.searchParams.get('what'), /RoninFlow: v2\.3\.1/);
});

test('formatBugMarkdown omits diagnostics when unchecked', () => {
  const md = formatBugMarkdown({
    title: 'Minor UI glitch',
    what: 'Button overlaps label.',
    platform: '',
    diag: { version: '2.3.1', install: 'Windows installer', osBrowser: 'Windows · Chrome', page: '#/', storage: 'server', theme: 'dark', errors: [] },
    includeDiag: false,
  });
  assert.match(md, /## Minor UI glitch/);
  assert.doesNotMatch(md, /Diagnostics/);
});
