// One-click updates for copies installed with the Windows installer.
//
// Installed copies run on their own bundled Node.js, which is how we recognise them:
//   Windows installer   <app>\node\node.exe      → download RoninFlow-Setup-<v>.exe and run it silently; the installer
//                                                   stops this server, replaces the files and starts RoninFlow again.
//   macOS / Linux       <app>/node/bin/node        → download RoninFlow-<v>-<os>-<arch>.tar.gz, swap <app> for the new
//   (install.sh)                                     copy (the old one is kept as <app>.old) and exit; launchd/systemd
//                                                   starts the new version. Only when run by that service (TJ_SERVICE=1).
//   Source folder       node server.js in a copy of  → download RoninFlow-<v>-source.tar.gz, copy its files over <app> (each
//   (no .git)             the code                       replaced file kept in <app>/.update-backup/<old version>), install
//                                                   packages if the list changed, rebuild, then restart: through the
//                                                   Windows "Trade Journal" task, the launchd/systemd service, or by hand.
//                                                   Any failure puts every file back as it was.
// Every download is checked against the release's SHA256SUMS.txt (refused without one) and the journal is backed up
// first. Data lives outside <app> and is never touched. Docker and git checkouts get instructions instead.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile } from 'node:child_process';

export const GITHUB_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const MAX_BYTES = 300 * 1024 * 1024;

/** 'installer' (Windows) | 'unix' (macOS / Linux install.sh) | 'docker' | 'git' (a git checkout) | 'source' (a copy of the code) */
export function installType(root, { platform = process.platform, execPath = process.execPath, env = process.env } = {}) {
  if (env.TJ_DOCKER) return 'docker';
  const bundled = path.win32.join(root, 'node', 'node.exe').toLowerCase();
  if (platform === 'win32' && path.win32.resolve(execPath).toLowerCase() === bundled) return 'installer';
  if ((platform === 'darwin' || platform === 'linux') && path.posix.resolve(execPath) === path.posix.join(root, 'node', 'bin', 'node')) return 'unix';
  if (fs.existsSync(path.join(root, '.git'))) return 'git';
  return 'source';
}

/** The release package name for this macOS / Linux machine, e.g. RoninFlow-1.2.0-macos-arm64.tar.gz */
export const unixAsset = (version, platform = process.platform, arch = process.arch) =>
  `RoninFlow-${version}-${platform === 'darwin' ? 'macos' : 'linux'}-${arch === 'arm64' ? 'arm64' : 'x64'}.tar.gz`;

/** The release's source package, for copies that run from the source code. */
export const sourceAsset = (version) => `RoninFlow-${version}-source.tar.gz`;

/** Folders of a source copy an update never writes into: your data, logs, installed packages, the build and git. */
export const KEEP = ['data', 'logs', 'node_modules', 'dist', '.git', '.update-backup', '.iq-sync'];
const kept = (rel) => KEEP.includes(rel.split('/')[0]);

/**
 * The packages a copy needs, without its own version number: a new release always changes that, but packages only need
 * installing when this changes.
 */
export function packageList(root) {
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); } catch { return null; } };
  const pkg = read('package.json') || {}, lock = read('package-lock.json') || {};
  const { '': _self, ...locked } = lock.packages || {};
  return JSON.stringify([pkg.dependencies, pkg.devDependencies, pkg.optionalDependencies, locked]);
}

/** Every file under `dir`, as '/'-separated paths relative to it. */
export function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

/**
 * Copy the files of `fresh` over `root`. Files that change are first copied to `backupDir`; returns { changed, added,
 * undo() } where undo puts every changed file back and removes the added ones.
 */
export function overlay(fresh, root, backupDir) {
  const changed = [], added = [];
  for (const rel of listFiles(fresh)) {
    if (kept(rel)) continue;
    const src = path.join(fresh, ...rel.split('/')), dest = path.join(root, ...rel.split('/'));
    const now = fs.readFileSync(src);
    if (fs.existsSync(dest)) {
      const was = fs.readFileSync(dest);
      if (was.equals(now)) continue;
      const b = path.join(backupDir, ...rel.split('/'));
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.writeFileSync(b, was);
      changed.push(rel);
    } else added.push(rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, now);
  }
  const undo = () => {
    for (const rel of changed) { try { fs.copyFileSync(path.join(backupDir, ...rel.split('/')), path.join(root, ...rel.split('/'))); } catch { /* keep going */ } }
    for (const rel of added) { try { fs.rmSync(path.join(root, ...rel.split('/')), { force: true }); } catch { /* keep going */ } }
  };
  return { changed, added, undo };
}

/** A PowerShell script as -EncodedCommand wants it (UTF-16LE, base64), so paths with spaces or quotes need no escaping. */
export const ps = (script) => Buffer.from(script, 'utf16le').toString('base64');
const psq = (t) => `'${String(t).replace(/'/g, "''")}'`;

/**
 * Windows, a source copy run by the "Trade Journal" task: what starts it again after an update. This server runs inside
 * the task, and Windows ends every process of a task when it finishes, so a helper started normally would stop with it.
 * The helper is created through WMI instead, outside the task: it waits for this server to stop and for the task to
 * end, starts the task again, and if that didn't take, runs the task's launcher itself.
 */
export function restartScript(pid, vbs) {
  const helper = [
    `Wait-Process -Id ${Number(pid)} -Timeout 120 -ErrorAction SilentlyContinue`,
    "for ($i = 0; $i -lt 30 -and (Get-ScheduledTask -TaskName 'Trade Journal' -ErrorAction SilentlyContinue).State -eq 'Running'; $i++) { Start-Sleep -Seconds 1 }",
    "Start-ScheduledTask -TaskName 'Trade Journal' -ErrorAction SilentlyContinue",
    'Start-Sleep -Seconds 8',
    `if ((Get-ScheduledTask -TaskName 'Trade Journal' -ErrorAction SilentlyContinue).State -ne 'Running') { Start-Process -FilePath 'wscript.exe' -ArgumentList ('"' + ${psq(vbs)} + '"') -WindowStyle Hidden }`,
  ].join('; ');
  const cmd = `powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${ps(helper)}`;
  return `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${psq(cmd)} }; if ($r.ReturnValue -ne 0) { throw "WMI could not start the restart helper ($($r.ReturnValue))" }`;
}

/** The Windows installer and checksum file attached to a GitHub release (or nulls). */
export function pickAssets(release, unixName = null) { // unixName: the exact package to use (macOS / Linux, or a source copy)
  const assets = Array.isArray(release?.assets) ? release.assets : [];
  const exe = unixName ? assets.find((a) => a.name === unixName) : assets.find((a) => /^RoninFlow-Setup-[\w.-]+\.exe$/i.test(a.name || ''));
  const sums = assets.find((a) => /^SHA256SUMS(\.txt)?$/i.test(a.name || ''));
  return {
    exe: exe ? { name: exe.name, url: exe.browser_download_url, size: exe.size } : null,
    sums: sums ? { name: sums.name, url: sums.browser_download_url } : null,
  };
}

/** The expected hash for `name` from a `sha256sum` listing ("<hex>  <name>" or "<hex> *<name>"). */
export function expectedHash(listing, name) {
  for (const line of String(listing || '').split(/\r?\n/)) {
    const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (m && m[2].trim() === name) return m[1].toLowerCase();
  }
  return null;
}

const allowedUrl = (u, hosts) => {
  try { const x = new URL(u); return x.protocol === 'https:' && hosts.includes(x.hostname); } catch { return false; }
};

/** Download over HTTPS from an allowed host into `dest`, returning its SHA-256. `onProgress(fraction)` while it runs. */
export async function download(url, dest, { hosts = GITHUB_HOSTS, ua = 'RoninFlow updater', onProgress = () => {}, fetchImpl = fetch, maxBytes = MAX_BYTES, allowHttp = false } = {}) {
  const ok = (u) => allowedUrl(u, hosts) || (allowHttp && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(u));
  if (!ok(url)) throw new Error(`Refusing to download from ${url}`);
  const r = await fetchImpl(url, { headers: { 'User-Agent': ua, Accept: 'application/octet-stream' }, redirect: 'follow', signal: AbortSignal.timeout(10 * 60e3) });
  if (!r.ok) throw new Error(`Download failed (${r.status})`);
  if (r.url && !ok(r.url)) throw new Error(`Download was redirected to an unexpected address (${new URL(r.url).hostname})`);
  const total = Number(r.headers.get('content-length')) || 0;
  if (total > maxBytes) throw new Error('Download is unexpectedly large');
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(dest);
  let got = 0;
  try {
    for await (const chunk of r.body) {
      got += chunk.length;
      if (got > maxBytes) throw new Error('Download is unexpectedly large');
      hash.update(chunk);
      if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
      if (total) onProgress(got / total);
    }
  } catch (e) { out.destroy(); fs.rmSync(dest, { force: true }); throw e; }
  await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  return hash.digest('hex');
}

/**
 * Updater state machine shared with the UI through /api/system/info → `update`.
 * deps: { root, version, newer(a,b), getRelease(): Promise<release json>, backup(): bool, log, platform?, execPath?, env?, run? }
 */
export function createUpdater(deps) {
  const { root, version, newer, getRelease, backup = () => true, log = () => {} } = deps;
  const run = deps.run || ((exe, args) => spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref());
  const exit = deps.exit || (() => process.exit(0));
  const env = deps.env || process.env;
  const type = installType(root, deps);
  const platform = deps.platform || process.platform;
  const execPath = deps.execPath || process.execPath;
  // a macOS / Linux copy can only restart itself when launchd / systemd runs it (they start it again after we exit);
  // a source copy updates itself and then restarts the same way, or through the Windows "Trade Journal" task
  const restartWith = type !== 'source' ? null
    : env.TJ_SERVICE === '1' ? 'service'
    : platform === 'win32' && fs.existsSync(path.join(root, 'scripts', 'start-hidden.vbs')) ? 'task' // written by the autostart setup
    : 'manual';
  const canAuto = type === 'installer' || (type === 'unix' && env.TJ_SERVICE === '1') || type === 'source';
  /** Run a program and wait for it (packages, the build). */
  const exec = deps.exec || ((file, args, opts = {}) => new Promise((res, rej) => execFile(file, args, { cwd: root, windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 15 * 60e3, ...opts }, (e, out, err) => (e ? rej(new Error(String(err || e.message).trim().split(/\r?\n/).slice(-3).join(' '))) : res(out)))));
  let st = { state: 'idle' };

  const status = () => ({ installType: type, canAutoUpdate: canAuto, restartWith, ...st });

  async function start() {
    if (!canAuto) throw Object.assign(new Error('This copy of RoninFlow can’t update itself — see the instructions.'), { code: 400 });
    if (['downloading', 'verifying', 'installing'].includes(st.state)) return status();
    if (st.state === 'restart') throw Object.assign(new Error('The update is installed: restart RoninFlow to finish.'), { code: 409 });
    const release = await getRelease();
    const target = String(release?.tag_name || '').replace(/^v/, '');
    if (!target || !newer(target, version)) throw Object.assign(new Error('You already have the newest version.'), { code: 409 });
    const unixName = type === 'unix' ? unixAsset(target, deps.platform, deps.arch) : type === 'source' ? sourceAsset(target) : null;
    const { exe, sums } = pickAssets(release, unixName);
    if (!exe) throw Object.assign(new Error(`Release ${target} has no ${unixName || 'Windows installer'}${type === 'source' ? ' (releases before 2.6.4 don’t have one)' : ''}.`), { code: 409 });
    if (!sums) throw Object.assign(new Error(`Release ${target} has no SHA256SUMS.txt, so the download can’t be verified. Download it from GitHub instead.`), { code: 409 });

    st = { state: 'downloading', target, progress: 0 };
    (async () => {
      // macOS / Linux: work next to the app folder so the final swap is a same-disk rename
      const dir = fs.mkdtempSync(type === 'unix' ? path.join(path.dirname(root), '.update-') : path.join(os.tmpdir(), 'roninflow-update-'));
      const file = path.join(dir, exe.name);
      try {
        const sumsFile = path.join(dir, 'SHA256SUMS.txt');
        await download(sums.url, sumsFile, deps.downloadOpts);
        const want = expectedHash(fs.readFileSync(sumsFile, 'utf8'), exe.name);
        if (!want) throw new Error(`SHA256SUMS.txt has no entry for ${exe.name}.`);
        const got = await download(exe.url, file, { ...deps.downloadOpts, onProgress: (p) => { st = { ...st, progress: p }; } });
        st = { ...st, state: 'verifying', progress: 1 };
        if (got !== want) throw new Error('The downloaded installer doesn’t match the release’s checksum, so it wasn’t run.');
        if (!backup()) log('[update] backup before updating failed — continuing, your data folder is not touched by the installer');
        st = { ...st, state: 'installing' };
        log(`[update] installing RoninFlow ${target} (you have ${version})`);
        if (type === 'source') {
          await applySource(file, dir);
          fs.rmSync(dir, { recursive: true, force: true });
          if (restartWith === 'manual') { st = { state: 'restart', target }; log(`[update] RoninFlow ${target} is installed — restart it to finish`); return; }
          log('[update] restarting into the new version');
          // Windows: once this server has stopped, start the "Trade Journal" task again (only this server stops; no other
          // Node.js program on the PC is touched). launchd / systemd start it again by themselves.
          if (restartWith === 'task') {
            try { await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', ps(restartScript(process.pid, path.join(root, 'scripts', 'start-hidden.vbs')))], { timeout: 30e3 }); }
            catch (e) { log('[update] couldn’t arrange the restart:', e.message, '— start RoninFlow again by hand'); }
          }
          setTimeout(exit, 800);
        } else if (type === 'unix') {
          await swapUnix(file, dir);
          fs.rmSync(dir, { recursive: true, force: true });
          log('[update] restarting into the new version');
          setTimeout(exit, 800); // launchd / systemd starts the new copy
        } else {
          // The installer stops this server, replaces the app files and starts RoninFlow again in the background.
          setTimeout(() => run(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', `/LOG=${path.join(dir, 'install.log')}`]), 600);
        }
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        log('[update] failed:', e.message);
        st = { state: 'error', target, error: e.message };
      }
    })();
    return status();
  }

  /** npm, run with this Node.js (no shell needed): bundled with Node next to node(.exe), else the one on the PATH. */
  function npm(args) {
    const cli = [path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(path.dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((p) => fs.existsSync(p));
    return cli ? exec(execPath, [cli, ...args]) : exec(platform === 'win32' ? 'npm.cmd' : 'npm', args, { shell: platform === 'win32' });
  }
  const build = () => exec(execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { env: { ...env, NODE_ENV: 'production' } });

  /**
   * A source copy: unpack the release's source, copy it over <app> (keeping data, logs, packages), install packages if
   * their list changed, and rebuild. On any failure every file is put back and the old version is rebuilt.
   */
  async function applySource(file, dir) {
    await new Promise((res, rej) => execFile('tar', ['-xzf', file, '-C', dir], { windowsHide: true }, (e) => (e ? rej(new Error(`Couldn’t unpack the update: ${e.message}`)) : res())));
    const fresh = path.join(dir, 'roninflow');
    if (!['server.js', 'package.json', 'src/main.jsx'].every((f) => fs.existsSync(path.join(fresh, f)))) throw new Error('The update package is missing files.');
    const backupDir = path.join(root, '.update-backup', `${version}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
    const before = packageList(root);
    const ov = overlay(fresh, root, backupDir);
    log(`[update] ${ov.changed.length} files updated, ${ov.added.length} added (the old ones are in ${path.relative(root, backupDir)})`);
    try {
      if (packageList(root) !== before || !fs.existsSync(path.join(root, 'node_modules', 'vite'))) {
        st = { ...st, step: 'packages' };
        log('[update] installing packages');
        await npm(['install', '--no-audit', '--no-fund']);
      }
      st = { ...st, step: 'build' };
      log('[update] rebuilding');
      await build();
      // keep the last three updates' old files
      try {
        const all = fs.readdirSync(path.join(root, '.update-backup')).sort();
        for (const d of all.slice(0, -3)) fs.rmSync(path.join(root, '.update-backup', d), { recursive: true, force: true });
      } catch { /* nothing to tidy */ }
    } catch (e) {
      log('[update] putting the old version back:', e.message);
      ov.undo();
      try { await build(); } catch { /* the next start rebuilds it */ }
      throw new Error(`The update couldn’t be finished, so the old version was put back (${e.message})`);
    }
  }

  /** Unpack the release next to <app> and swap folders; on any failure <app> is put back as it was. */
  async function swapUnix(file, dir) {
    await new Promise((res, rej) => execFile('tar', ['-xzf', file, '-C', dir], (e) => (e ? rej(new Error(`Couldn’t unpack the update: ${e.message}`)) : res())));
    const fresh = path.join(dir, 'roninflow');
    if (!fs.existsSync(path.join(fresh, 'server.js')) || !fs.existsSync(path.join(fresh, 'node', 'bin', 'node'))) throw new Error('The update package is missing files.');
    const old = `${root}.old`;
    fs.rmSync(old, { recursive: true, force: true });
    fs.renameSync(root, old);
    try { fs.renameSync(fresh, root); }
    catch (e) { fs.renameSync(old, root); throw new Error(`Couldn’t put the new version in place: ${e.message}`); }
  }

  return { status, start, type };
}
