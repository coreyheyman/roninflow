import { useMemo, useState } from 'react';
import { Bug, Check, ChevronDown, ChevronRight, Copy, ExternalLink } from 'lucide-react';
import { Modal, ModalHead, useToast } from './ui';
import {
  buildGitHubIssueUrl,
  collectDiagnostics,
  formatBugMarkdown,
  formatDiagnosticsText,
} from '../lib/bugReport';

const PLATFORMS = ['RoninFlowX', 'ATAS', 'NinjaTrader', 'Quantower', 'MetaTrader', 'Sierra Chart', 'cTrader', 'Tradovate', 'CSV / Import'];

export default function BugReportModal({ open, onClose, sysInfo, storageMode, route, theme }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [what, setWhat] = useState('');
  const [platform, setPlatform] = useState('');
  const [includeDiag, setIncludeDiag] = useState(true);
  const [showDiag, setShowDiag] = useState(false);
  const [copied, setCopied] = useState(false);

  const diag = useMemo(
    () => (open ? collectDiagnostics({ sysInfo, storageMode, route, theme }) : null),
    [open, sysInfo, storageMode, route, theme],
  );
  const diagText = useMemo(() => (diag ? formatDiagnosticsText(diag) : ''), [diag]);
  const repoUrl = sysInfo?.repo ? `https://github.com/${sysInfo.repo}` : undefined;
  const canCopy = what.trim().length > 0 || title.trim().length > 0 || includeDiag;

  const togglePlatform = (name) => {
    setPlatform((cur) => (cur.trim().toLowerCase() === name.toLowerCase() ? '' : name));
  };

  const copyReport = async () => {
    const md = formatBugMarkdown({ title, what, platform, diag, includeDiag });
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      toast('Bug report copied to clipboard');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast('Could not access clipboard');
    }
  };

  const openGitHub = () => {
    const url = buildGitHubIssueUrl({ title, what, platform, diag, includeDiag, repoUrl });
    window.open(url, '_blank', 'noopener,noreferrer');
    toast('Opened pre-filled bug report on GitHub');
  };

  return (
    <Modal open={open} onClose={onClose} width={560}>
      <ModalHead
        title="Report a bug"
        sub="Opens a pre-filled GitHub issue. No trades, balances, account numbers, or keys are ever included."
        onClose={onClose}
      />
      <div className="modal-body col gap12" style={{ paddingTop: 6 }}>
        <div>
          <label className="label" htmlFor="rf-bug-title">Summary</label>
          <input
            id="rf-bug-title"
            className="input"
            style={{ width: '100%' }}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Chart colour editor doesn't open in full screen"
            maxLength={140}
          />
        </div>

        <div>
          <label className="label" htmlFor="rf-bug-what">What happened?</label>
          <textarea
            id="rf-bug-what"
            className="input"
            rows={4}
            style={{ width: '100%', resize: 'vertical', minHeight: 92, fontFamily: 'inherit' }}
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            placeholder="What you did, what you expected, and what happened instead."
          />
        </div>

        <div>
          <label className="label" htmlFor="rf-bug-plat">Platform / broker involved <span className="muted" style={{ fontWeight: 400 }}>(optional)</span></label>
          <div className="row gap6" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
            {PLATFORMS.map((p) => (
              <button
                key={p}
                type="button"
                className={`chip ${platform.trim().toLowerCase() === p.toLowerCase() ? 'on' : ''}`}
                onClick={() => togglePlatform(p)}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            id="rf-bug-plat"
            className="input"
            style={{ width: '100%' }}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            placeholder="Or type another platform, broker, or feature…"
            maxLength={100}
          />
        </div>

        <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--r)', padding: '10px 12px', background: 'var(--card-2)' }}>
          <div className="row between gap8">
            <label className="row gap8" style={{ fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" className="cbx" checked={includeDiag} onChange={(e) => setIncludeDiag(e.target.checked)} />
              <span>Include app diagnostics</span>
              {!!diag?.errors?.length && (
                <span className="badge neutral" style={{ fontSize: 11 }}>
                  {diag.errors.length} recent error{diag.errors.length === 1 ? '' : 's'}
                </span>
              )}
            </label>
            <button
              type="button"
              className="btn xs"
              onClick={() => setShowDiag((v) => !v)}
              style={{ gap: 4 }}
            >
              {showDiag ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Preview
            </button>
          </div>
          {showDiag && (
            <pre
              className="muted"
              style={{
                margin: '8px 0 0',
                padding: '8px 10px',
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--r-sm)',
                fontSize: 11.5,
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                maxHeight: 150,
                overflow: 'auto',
              }}
            >
              {diagText}
            </pre>
          )}
        </div>

        <div className="muted" style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
          <Bug size={13} style={{ flexShrink: 0 }} />
          <span>You can also drag and drop screenshots directly on the GitHub issue page.</span>
        </div>
      </div>

      <div className="modal-foot" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={copyReport} disabled={!canCopy}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied' : 'Copy report'}
        </button>
        <div className="row gap8">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn white" onClick={openGitHub}>
            <ExternalLink size={14} /> Open on GitHub
          </button>
        </div>
      </div>
    </Modal>
  );
}
