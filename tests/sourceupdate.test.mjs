import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { installType, createUpdater, overlay, sourceAsset } from '../updater.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;
const put = (dir, rel, text) => { const f = path.join(dir, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const read = (dir, rel) => fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8');

function serve(files) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => { const b = files[req.url]; if (!b) { res.statusCode = 404; return res.end(); } res.setHeader('content-length', b.length); res.end(b); });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
  });
}

/** A source copy of 1.1.0 (with your data, packages and a file of your own) and the 1.2.0 source package. */
function fixture({ pkgChange = false } = {}) {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-src-'));
  put(app, 'server.js', '// 1.1.0');
  put(app, 'package.json', '{"version":"1.1.0"}');
  put(app, 'src/main.jsx', '// old main');
  put(app, 'data/journal.json', '{"mine":true}');
  put(app, 'node_modules/x/index.js', 'installed');
  put(app, 'node_modules/vite/package.json', '{}');
  put(app, 'notes-of-mine.txt', 'keep me');
  const pkg = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-srcpkg-'));
  const r = path.join(pkg, 'roninflow');
  put(r, 'server.js', '// 1.2.0');
  put(r, 'package.json', pkgChange ? '{"version":"1.2.0","dependencies":{"y":"1"}}' : '{"version":"1.2.0"}'); // a new version number alone installs nothing
  put(r, 'src/main.jsx', '// new main');
  put(r, 'src/lib/added.js', '// new file');
  put(r, 'data/journal.json', '{"from the package":true}'); // must never reach your data folder
  const name = sourceAsset('1.2.0');
  execFileSync('tar', ['-czf', path.join(pkg, name), '-C', pkg, 'roninflow']);
  return { app, name, tarball: fs.readFileSync(path.join(pkg, name)) };
}

async function updater(fx, { platform = 'linux', env = { TJ_SERVICE: '1' }, buildFails = false } = {}) {
  const { srv, base } = await serve({ [`/${fx.name}`]: fx.tarball, '/SHA256SUMS.txt': Buffer.from(`${sha(fx.tarball)}  ${fx.name}\n`) });
  const calls = [], exits = [], ran = [];
  const up = createUpdater({
    root: fx.app, version: '1.1.0', newer, platform, execPath: '/usr/bin/node', env,
    getRelease: async () => ({ tag_name: 'v1.2.0', assets: [{ name: fx.name, browser_download_url: `${base}/${fx.name}` }, { name: 'SHA256SUMS.txt', browser_download_url: `${base}/SHA256SUMS.txt` }] }),
    backup: () => true, downloadOpts: { allowHttp: true }, exit: () => exits.push(1), run: (file, args) => ran.push({ file, args }),
    exec: async (file, args) => { calls.push([file, ...args].join(' ')); if (buildFails && args.includes('build')) throw new Error('vite: syntax error'); return ''; },
  });
  return { srv, up, calls, exits, ran };
}
const settle = async (up, exits) => {
  for (let i = 0; i < 200 && !exits.length && !['error', 'restart'].includes(up.status().state); i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 900));
};

test('source copies: a git checkout updates with git, any other copy of the code updates itself', () => {
  const a = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-type-'));
  assert.equal(installType(a, { platform: 'win32', execPath: 'C:\\Program Files\\nodejs\\node.exe', env: {} }), 'source');
  fs.mkdirSync(path.join(a, '.git'));
  assert.equal(installType(a, { platform: 'win32', execPath: 'C:\\Program Files\\nodejs\\node.exe', env: {} }), 'git');
  const up = createUpdater({ root: a, version: '1.1.0', newer, platform: 'linux', execPath: '/usr/bin/node', env: {}, getRelease: async () => ({}) });
  assert.equal(up.status().canAutoUpdate, false);
});

test('source copy: files are replaced, your data / packages / own files are kept, it rebuilds and restarts', async () => {
  const fx = fixture();
  const { srv, up, calls, exits } = await updater(fx);
  try {
    assert.equal(up.status().canAutoUpdate, true);
    assert.equal(up.status().restartWith, 'service');
    await up.start(); await settle(up, exits);
    assert.equal(up.status().error, undefined);
    assert.equal(read(fx.app, 'server.js'), '// 1.2.0');
    assert.equal(read(fx.app, 'src/main.jsx'), '// new main');
    assert.equal(read(fx.app, 'src/lib/added.js'), '// new file');
    assert.equal(read(fx.app, 'data/journal.json'), '{"mine":true}');
    assert.equal(read(fx.app, 'node_modules/x/index.js'), 'installed');
    assert.equal(read(fx.app, 'notes-of-mine.txt'), 'keep me');
    const [b] = fs.readdirSync(path.join(fx.app, '.update-backup'));
    assert.match(b, /^1\.1\.0-/);
    assert.equal(read(path.join(fx.app, '.update-backup', b), 'server.js'), '// 1.1.0');
    assert.ok(calls.some((c) => c.includes('vite') && c.endsWith('build')), 'rebuilt');
    assert.ok(!calls.some((c) => c.includes('install')), 'same packages: nothing installed');
    assert.equal(exits.length, 1);
  } finally { srv.close(); }
});

test('source copy: a changed package list installs packages before the build', async () => {
  const fx = fixture({ pkgChange: true });
  const { srv, up, calls, exits } = await updater(fx);
  try {
    await up.start(); await settle(up, exits);
    const i = calls.findIndex((c) => c.includes('install')), b = calls.findIndex((c) => c.endsWith('build'));
    assert.ok(i >= 0 && b > i, 'packages, then the build');
  } finally { srv.close(); }
});

test('source copy: a failed build puts every file back as it was', async () => {
  const fx = fixture();
  const { srv, up, exits } = await updater(fx, { buildFails: true });
  try {
    await up.start(); await settle(up, exits);
    assert.equal(up.status().state, 'error');
    assert.match(up.status().error, /old version was put back/);
    assert.equal(read(fx.app, 'server.js'), '// 1.1.0');
    assert.equal(read(fx.app, 'src/main.jsx'), '// old main');
    assert.ok(!fs.existsSync(path.join(fx.app, 'src', 'lib', 'added.js')), 'new files taken out again');
    assert.equal(exits.length, 0, 'still running the old version');
  } finally { srv.close(); }
});

test('source copy started by hand: installed, then waits for you to restart it', async () => {
  const fx = fixture();
  const { srv, up, exits } = await updater(fx, { env: {} });
  try {
    assert.equal(up.status().restartWith, 'manual');
    await up.start(); await settle(up, exits);
    assert.equal(up.status().state, 'restart');
    assert.equal(read(fx.app, 'server.js'), '// 1.2.0');
    assert.equal(exits.length, 0);
    await assert.rejects(up.start(), /restart RoninFlow to finish/);
  } finally { srv.close(); }
});

test('source copy on Windows with autostart: restarts through the "Trade Journal" task, from a helper outside the task', async () => {
  const fx = fixture();
  put(fx.app, 'scripts/start-hidden.vbs', "' launcher");
  const { srv, up, exits, calls } = await updater(fx, { platform: 'win32', env: {} });
  try {
    assert.equal(up.status().restartWith, 'task');
    await up.start(); await settle(up, exits);
    assert.equal(exits.length, 1);
    const call = calls.find((c) => c.startsWith('powershell.exe'));
    assert.ok(call, 'asked PowerShell to arrange the restart');
    const outer = Buffer.from(call.split(' ').at(-1), 'base64').toString('utf16le');
    assert.match(outer, /Invoke-CimMethod -ClassName Win32_Process -MethodName Create/, 'helper is created through WMI, outside the task');
    const inner = Buffer.from(outer.match(/-EncodedCommand (\S+?)'/)[1], 'base64').toString('utf16le');
    assert.match(inner, new RegExp(`Wait-Process -Id ${process.pid}`));
    assert.match(inner, /Start-ScheduledTask -TaskName 'Trade Journal'/);
    assert.match(inner, /wscript\.exe/, 'falls back to the launcher');
    assert.ok(inner.includes(path.join(fx.app, 'scripts', 'start-hidden.vbs')));
    assert.doesNotMatch(inner, /Stop-Process/, 'no other process is touched');
  } finally { srv.close(); }
});

test('overlay skips data, logs, packages, the build and git', () => {
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ov-')), root = fs.mkdtempSync(path.join(os.tmpdir(), 'rf-ovr-'));
  for (const d of ['data', 'logs', 'node_modules', 'dist', '.git']) put(fresh, `${d}/x.txt`, 'from package');
  put(fresh, 'a.js', 'new');
  const r = overlay(fresh, root, path.join(root, '.update-backup', 't'));
  assert.deepEqual(r.added, ['a.js']);
  for (const d of ['data', 'logs', 'node_modules', 'dist', '.git']) assert.ok(!fs.existsSync(path.join(root, d)));
});
