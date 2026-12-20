import { Copy, ExternalLink, HeartHandshake } from 'lucide-react';
import { useStore } from '../store/store';
import { useToast } from './ui';
import { IS_VIEWER } from '../lib/shareMode';
import { DISCLOSURE, PARTNERS, dealsOn, isLive, livePartners } from '../lib/partners';

/** Whether to show deals here: on in Settings, not a shared journal, and at least one firm with a link or code. */
export function useDeals() {
  const { state } = useStore();
  const on = dealsOn(state.settings, { viewer: IS_VIEWER });
  return { on, live: on ? livePartners() : [] };
}

const copy = async (text, toast) => {
  try { await navigator.clipboard.writeText(text); toast(`Copied ${text}`); } catch { toast(text); }
};

/** Accounts → "Prop firm deals": every firm with a code or link, under the disclosure. */
export default function PartnerDeals() {
  const { live } = useDeals();
  const toast = useToast();
  return (
    <div className="col gap16">
      <div className="panel row gap12" style={{ padding: '14px 16px', alignItems: 'flex-start' }}>
        <HeartHandshake size={18} style={{ color: 'var(--primary)', flexShrink: 0, marginTop: 1 }} />
        <div className="col gap4">
          <div style={{ fontSize: 13.5 }}>{DISCLOSURE}</div>
          <div className="muted" style={{ fontSize: 12 }}>Using a code is entirely optional. You can hide these in Settings → General → Prop firm deals.</div>
        </div>
      </div>
      <div className="deal-grid">
        {live.map((p) => (
          <div key={p.id} className="panel col gap8" style={{ padding: 16 }}>
            <div className="row between gap8">
              <div style={{ fontWeight: 600 }}>{p.name}</div>
              {p.offer && <span className="chip on" style={{ fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>{p.offer}</span>}
            </div>
            {p.code && (
              <button className="btn sm" style={{ alignSelf: 'flex-start', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }} title="Copy code" onClick={() => copy(p.code, toast)}>
                {p.code} <Copy size={13} />
              </button>
            )}
            {p.url && (
              <a className="btn sm ghost" style={{ alignSelf: 'flex-start' }} href={p.url} target="_blank" rel="sponsored noopener noreferrer">
                Visit {p.name} <ExternalLink size={13} />
              </a>
            )}
            <div className="muted" style={{ fontSize: 11.5 }}>Affiliate {p.code ? 'code' : 'link'}: I earn a commission if you use it.</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One quiet line under "Prop firm" when adding an account at a firm with a code or link. */
export function PartnerHint({ firm }) {
  const { on } = useDeals();
  const toast = useToast();
  const p = PARTNERS.find((x) => x.id === firm);
  if (!on || !isLive(p)) return null;
  return (
    <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>
      New {p.name} account?{' '}
      {p.code ? <>Code <button type="button" className="linklike" onClick={() => copy(p.code, toast)} title="Copy code">{p.code}</button>{p.offer ? ` (${p.offer})` : ''}</> : p.offer ? `${p.offer}: ` : ''}
      {p.url && <>{p.code ? ' · ' : ''}<a href={p.url} target="_blank" rel="sponsored noopener noreferrer">{p.code ? 'link' : `${p.name} link`}</a></>}
      {' '}· my affiliate {p.code ? 'code' : 'link'}, I earn a commission. It helps keep RoninFlow going.
    </span>
  );
}
