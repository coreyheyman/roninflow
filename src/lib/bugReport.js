// Bug report diagnostics, recent client error ring buffer, and pre-filled GitHub Issue URL builder.
// Strictly privacy-safe: never collects account numbers, balances, trades, API keys, passwords, or user paths.
import pkg from '../../package.json' with { type: 'json' };
import { IS_DEMO, REPO_URL } from './demoMode';

const PKG_VERSION = pkg.version || '';

const MAX_ERRORS = 8;
const recentErrors = [];

export function scrub(text) {
  return String(text || '')
    .replace(/[A-Za-z]:\\Users\\[^\\\s]+/gi, '<user>')
    .replace(/\/(?:Users|home)\/[^/\s]+/gi, '<user>')
    .replace(/([?&](?:token|key|secret|apikey|api_key|auth|password)=)[^&\s]+/gi, '$1<redacted>')
    .replace(/\b(?:sk-[a-zA-Z0-9_-]{12,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,})\b/g, '<redacted>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 220);
}

function shortSource(src) {
  if (!src) return '';
  try {
    const u = new URL(src, window.location.origin);
    return u.pathname.replace(/^\/+/, '').slice(-60);
  } catch {
    return scrub(src).slice(-60);
  }
}

function pushError(entry) {
  const msg = scrub(entry.message);
  if (!msg) return;
  const item = { at: new Date().toISOString().slice(11, 19), msg, where: entry.where || '' };
  const last = recentErrors[recentErrors.length - 1];
  if (last && last.msg === item.msg && last.where === item.where) return;
  recentErrors.push(item);
  if (recentErrors.length > MAX_ERRORS) recentErrors.shift();
}

/** Capture recent uncaught JS errors in memory so bug reports include useful context. */
export function installErrorCapture() {
  if (typeof window === 'undefined' || window.__rfErrCapture) return;
  window.__rfErrCapture = true;
  window.addEventListener('error', (e) => {
    const loc = e.filename ? `${shortSource(e.filename)}${e.lineno ? `:${e.lineno}` : ''}` : '';
    pushError({ message: e.message || e.error?.message || 'Uncaught error', where: loc });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    pushError({ message: r instanceof Error ? r.message : String(r || 'Unhandled rejection'), where: 'promise' });
  });
}

export function getRecentErrors() {
  return recentErrors.slice();
}

function parseBrowserOs(ua = '', serverPlatform = '') {
  const os = serverPlatform === 'win32' || /Windows/i.test(ua) ? 'Windows'
    : serverPlatform === 'darwin' || /Mac OS X|Macintosh/i.test(ua) ? 'macOS'
      : /Android/i.test(ua) ? 'Android'
        : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
          : serverPlatform === 'linux' || /Linux/i.test(ua) ? 'Linux'
            : 'Unknown OS';
  const br = ua.match(/Edg\/([\d.]+)/) ? `Edge ${ua.match(/Edg\/([\d.]+)/)[1].split('.')[0]}`
    : ua.match(/Firefox\/([\d.]+)/) ? `Firefox ${ua.match(/Firefox\/([\d.]+)/)[1].split('.')[0]}`
      : ua.match(/Chrome\/([\d.]+)/) ? `Chrome ${ua.match(/Chrome\/([\d.]+)/)[1].split('.')[0]}`
        : ua.match(/Version\/([\d.]+).*Safari/) ? `Safari ${ua.match(/Version\/([\d.]+)/)[1].split('.')[0]}`
          : 'Browser';
  return `${os} · ${br}`;
}

export function detectInstallMethod({ isDemo = IS_DEMO, sysInfo = null } = {}) {
  if (isDemo) return 'Live demo';
  const t = sysInfo?.update?.installType;
  if (t === 'installer') return 'Windows installer';
  if (t === 'docker') return 'Docker';
  return 'From source';
}

export function collectDiagnostics({ sysInfo = null, storageMode = '', route = [], theme = '', isDemo = IS_DEMO } = {}) {
  const version = sysInfo?.version || PKG_VERSION || 'unknown';
  const install = detectInstallMethod({ isDemo, sysInfo });
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const vp = typeof window !== 'undefined' ? `${window.innerWidth}×${window.innerHeight}` : '';
  const page = Array.isArray(route) && route.length ? `#/${route.slice(0, 2).join('/')}` : '#/';
  return {
    version,
    install,
    installRaw: isDemo ? 'demo' : (sysInfo?.update?.installType || 'unknown'),
    osBrowser: parseBrowserOs(ua, sysInfo?.platform),
    viewport: vp,
    page,
    storage: isDemo ? 'demo' : (storageMode || 'local'),
    theme: theme || 'dark',
    errors: getRecentErrors(),
  };
}

export function formatDiagnosticsText(diag) {
  const lines = [
    `- RoninFlow: v${diag.version} (${diag.installRaw === 'unix' ? 'macOS / Linux installer' : diag.install})`,
    `- Environment: ${diag.osBrowser}${diag.viewport ? ` · ${diag.viewport}` : ''}`,
    `- Page / Mode: ${diag.page} · ${diag.storage} · ${diag.theme} theme`,
  ];
  if (diag.errors?.length) {
    lines.push('- Recent browser errors:');
    for (const e of diag.errors) lines.push(`  - [${e.at}] ${e.msg}${e.where ? ` (${e.where})` : ''}`);
  }
  return lines.join('\n');
}

export function formatBugMarkdown({ title = '', what = '', platform = '', diag = null, includeDiag = true }) {
  const parts = [];
  if (title.trim()) parts.push(`## ${title.trim()}`);
  parts.push(`### What happened\n${what.trim() || '(no description)'}`);
  if (platform.trim()) parts.push(`### Platform / broker\n${platform.trim()}`);
  if (includeDiag && diag) parts.push(`### Diagnostics\n${formatDiagnosticsText(diag)}`);
  return parts.join('\n\n');
}

export function buildGitHubIssueUrl({ title = '', what = '', platform = '', diag = null, includeDiag = true, repoUrl = REPO_URL }) {
  const base = `${String(repoUrl || REPO_URL).replace(/\/+$/, '')}/issues/new`;
  const body = includeDiag && diag
    ? `${what.trim()}\n\n---\n**Diagnostics (auto-filled, no account or trade data):**\n${formatDiagnosticsText(diag)}`
    : what.trim();
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    title: title.trim() || 'Bug: ',
    what: body.slice(0, 4500),
    version: diag?.version || PKG_VERSION || '',
    install: diag?.install || 'Windows installer',
  });
  if (platform.trim()) params.set('platform', platform.trim());
  return `${base}?${params.toString()}`;
}
