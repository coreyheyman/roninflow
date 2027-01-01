import { useEffect, useState } from 'react';
import { Camera, ShieldAlert, Check, Download, RefreshCw, ShieldCheck, Globe, CandlestickChart, Archive, Info, KeyRound, TriangleExclamationPoint as TriangleAlert, ExternalLink } from 'lucide-react';
import { useStore } from '../store/store';
import { Modal, ModalHead, Switch, useToast } from './ui';
import { LANGS } from '../lib/i18n';
import { fmtDate, fmtTime12, fmtMoney, curSymbol } from '../lib/stats';
import { useNetStatus } from './NetworkAccess';
import { IS_DEMO, DOWNLOAD_URL } from '../lib/demoMode';
import ShotSettings from './ShotSettings';
import RiskEnforce from './RiskEnforce';
import { usePlatform } from './AtasSync';

const jsonOf = async (r) => ((r.headers.get('content-type') || '').includes('json') ? r.json() : null);
const ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return ['UTC', 'America/New_York', 'America/Chicago', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Tokyo']; } })();

const TABS = [
  ['general', 'General', Globe],
  ['security', 'Security & privacy', ShieldCheck],
  ['risk', 'Risk enforcement', ShieldAlert],
  ['prices', 'Price data', CandlestickChart],
  ['shots', 'Screenshots', Camera],
  ['backups', 'Backups & updates', Archive],
  ['about', 'About & credits', Info],
];

const DemoNote = () => (
  <div className="demo-note">
    This part needs RoninFlow running on your own computer or server: password protection, encrypted API keys, price data
    for the execution charts, daily backups and update checks. <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer">Download RoninFlow</a> to use it.
  </div>
);

/** Everything that isn't part of trading itself, in one place. */
export default function SettingsCenter({ open, tab: initialTab = 'general', onClose, onNetwork, onCurrency, onPlaybook }) {
  const [tab, setTab] = useState(initialTab);
  const [was, setWas] = useState(open);
  if (was !== open) { setWas(open); if (open) setTab(initialTab); }
  if (!open) return null;
  return (
    <Modal open onClose={onClose} width={860}>
      <ModalHead title="Settings" sub="Language, security, price data, backups and updates" onClose={onClose} />
      <div className="set-wrap">
        <nav className="set-nav">
          {TABS.map(([id, label, Icon]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}><Icon size={15} /> <span>{label}</span></button>)}
        </nav>
        <div className="set-body">
          {tab === 'general' && <General onCurrency={onCurrency} onPlaybook={onPlaybook} />}
          {IS_DEMO && ['security', 'risk', 'prices', 'shots', 'backups'].includes(tab) && <DemoNote />}
          {!IS_DEMO && tab === 'risk' && <RiskEnforce />}
          {!IS_DEMO && tab === 'security' && <Security onNetwork={onNetwork} />}
          {!IS_DEMO && tab === 'prices' && <Prices />}
          {!IS_DEMO && tab === 'shots' && <ShotSettings />}
          {!IS_DEMO && tab === 'backups' && <Backups />}
          {tab === 'about' && <About />}
        </div>
      </div>
      <div className="modal-foot"><div className="grow" /><button className="btn white" onClick={onClose}>Done</button></div>
    </Modal>
  );
}

function General({ onCurrency, onPlaybook }) {
  const { state, setSetting, update, removeDemo } = useStore();
  const toast = useToast();
  const [name, setName] = useState(state.user?.name || '');
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <div className="col gap16">
      <div className="field">
        <label className="label">Your name</label>
        <div className="row gap8">
          <input className="input" style={{ maxWidth: 320 }} value={name} onChange={(e) => setName(e.target.value)} placeholder="Shown in the sidebar and used by the coach" />
          <button className="btn" disabled={name === (state.user?.name || '')} onClick={() => { update((s) => ({ ...s, user: { ...s.user, name: name.trim(), handle: s.user?.handle || name.trim() } })); toast('Saved'); }}>Save</button>
        </div>
      </div>
      <div className="field">
        <label className="label">Language</label>
        <div className="lang-grid">
          {LANGS.map((l) => <button key={l.code} className={`chip no-i18n ${(state.settings.language || 'en') === l.code ? 'on' : ''}`} onClick={() => setSetting('language', l.code)}>{(state.settings.language || 'en') === l.code && <Check size={12} />}{l.label}</button>)}
        </div>
        <span className="muted" style={{ fontSize: 12, marginTop: 6 }}>Menus, buttons, dates and numbers follow your language; your own notes and some detailed text stay as written. To pick a number style yourself, open Language in the menu by your name.</span>
      </div>
      <div className="field">
        <label className="label">Your time zone</label>
        <select className="select no-i18n" style={{ maxWidth: 360 }} value={state.settings.timeZone || 'device'} onChange={(e) => setSetting('timeZone', e.target.value)}>
          <option value="device">This device ({device})</option>
          {ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
        </select>
        <span className="muted" style={{ fontSize: 12, marginTop: 6 }}>Trades from live sync, broker connections and imports with a time zone are recorded in this time zone, so session days stay the same on every device.</span>
      </div>
      <div className="field">
        <label className="label" htmlFor="be-range">Breakeven range</label>
        <div className="row gap8" style={{ alignItems: 'center' }}>
          <span className="muted">±{curSymbol().trim()}</span>
          <input id="be-range" className="input" type="number" min="0" step="0.5" style={{ width: 110 }} value={state.settings.breakeven ?? 0}
            onChange={(e) => setSetting('breakeven', Math.max(0, Number(e.target.value) || 0))} />
        </div>
        <span className="muted" style={{ fontSize: 12, marginTop: 6 }}>{Number(state.settings.breakeven) > 0 ? `A trade that closes within ${fmtMoney(Number(state.settings.breakeven), { raw: true })} of zero, after fees, counts as breakeven instead of a win or a loss, and isn’t counted in your win rate.` : 'Only a trade that closes at exactly zero counts as breakeven.'} Used by win rate, win and loss counts and averages, the calendar, filters and the coach. Your P&L doesn’t change.</span>
      </div>
      <div className="field">
        <label className="label">Count a trade on</label>
        <div className="seg sm" style={{ alignSelf: 'flex-start' }}>
          {[['close', 'The day it closed'], ['entry', 'The day it opened'], ['session', 'The futures session']].map(([v, l]) => <button key={v} type="button" className={(state.settings.dayBasis || 'close') === v ? 'on' : ''} onClick={() => setSetting('dayBasis', v)}>{l}</button>)}
        </div>
        <span className="muted" style={{ fontSize: 12, marginTop: 6 }}>{state.settings.dayBasis === 'entry' ? 'A trade held overnight counts on the day you opened it.' : state.settings.dayBasis === 'session' ? 'A session starts at 6 PM New York time, so a trade closed on Sunday evening counts for Monday.' : 'A trade counts on the calendar day its result became real.'} Used by every statistic, review and calendar. Prop firm drawdown, payouts and risk limits keep their own day.</span>
      </div>
      <div className="field">
        <label className="label">Weekends in calendars</label>
        <div className="seg sm" style={{ alignSelf: 'flex-start' }}>
          {[['auto', 'Auto'], ['show', 'Show'], ['hide', 'Hide']].map(([v, l]) => <button key={v} type="button" className={(state.settings.calWeekends || 'auto') === v ? 'on' : ''} onClick={() => setSetting('calWeekends', v)}>{l}</button>)}
        </div>
        <span className="muted" style={{ fontSize: 12, marginTop: 6 }}>{(state.settings.calWeekends || 'auto') === 'show' ? 'Saturday and Sunday in every calendar, including the weekly review.' : state.settings.calWeekends === 'hide' ? 'Monday to Friday only — the calendars widen to fill the space. Weekend trades still count in week totals.' : 'Month calendars show weekends; on a phone and in the weekly review they appear only when you traded that weekend.'}</span>
      </div>
      <div className="field">
        <label className="label">Features</label>
        <label className="row gap8" style={{ fontSize: 13.5 }}><Switch on={state.settings.riskEnabled !== false} onChange={(v) => setSetting('riskEnabled', v)} /> Risk tiers <span className="muted" style={{ fontSize: 12 }}>(Risk Management page, today’s risk in the sidebar and diary)</span></label>
        <label className="row gap8" style={{ fontSize: 13.5, marginTop: 8 }}><Switch on={state.settings.partnerDeals !== false} onChange={(v) => setSetting('partnerDeals', v)} /> <span style={{ whiteSpace: 'nowrap' }}>Prop firm deals</span> <span className="muted" style={{ fontSize: 12 }}>(discount codes on Accounts → Prop firm deals, and one line when adding an account)</span></label>
        <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>These are the developer’s affiliate codes: using one earns a commission that helps keep RoninFlow maintained. Turn this off to hide them everywhere.</span>
        {state.trades.some((t) => t.demo) && <button className="btn sm" style={{ alignSelf: 'flex-start', marginTop: 8 }} onClick={() => { removeDemo(); toast('Demo data removed'); }}>Remove demo data</button>}
      </div>
      <div className="row gap8 wrap">
        <button className="btn" onClick={onCurrency}>Currency: {state.settings.currency?.code || 'USD'}</button>
        <button className="btn" onClick={onPlaybook}>Playbook, risk tiers & edge blockers</button>
      </div>
    </div>
  );
}

const LEAVES = [
  ['AI coach', 'Only if you choose an AI provider (Coach settings): the question and the journal figures it needs go to that provider. The built-in analytics and a local Ollama model keep everything on your computer.'],
  ['Price data', 'For the execution charts: the symbol and day go to the price source you pick (Settings → Price data). Bars from your platform add-on never leave your computer.'],
  ['Broker & exchange connections', 'Only the ones you connect: your journal logs in to them to read your trades. Credentials are stored encrypted here and sent only to that broker.'],
  ['Currency conversion', 'Only when you show amounts in another currency: today’s rate is fetched from open.er-api.com (or frankfurter.app). Nothing about you is sent.'],
  ['Chart library & font', 'Once: the TradingView Lightweight Charts library is downloaded from jsDelivr/unpkg and kept in data/vendor; the Inter font loads from Google Fonts.'],
  ['Update check', 'Once a day, if on (Settings → Backups & updates): asks GitHub for the newest release number. Nothing about you is sent.'],
];

function Security({ onNetwork }) {
  const [st] = useNetStatus([]);
  const [names, setNames] = useState(null);
  useEffect(() => { fetch('/api/vault').then(jsonOf).then((j) => setNames(j?.names || [])).catch(() => setNames(null)); }, []);
  return (
    <div className="col gap16">
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between">
          <b style={{ fontWeight: 600 }}><KeyRound size={14} style={{ verticalAlign: -2 }} /> Password</b>
          {st ? (st.hasPassword ? <span className="badge pos-soft"><Check size={12} /> Set</span> : st.hasPin ? <span className="badge neutral">Old PIN — replace it</span> : <span className="badge neutral">Not set</span>) : <span className="muted" style={{ fontSize: 12 }}>server not reachable</span>}
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>
          Other devices (phone, tablet, a home server in your browser) sign in with your password. Sessions end after 30 days without a visit, and repeated wrong attempts are blocked for a minute.
          {st?.hasPassword && (st.requireLocal ? ' This computer asks for it too.' : ' This computer opens without it — you can change that.')}
        </div>
        <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={onNetwork}>Password & network access…</button>
      </div>
      <div className="panel col gap6" style={{ padding: 14 }}>
        <b style={{ fontWeight: 600 }}>Saved keys are encrypted</b>
        <div className="muted" style={{ fontSize: 12.5 }}>
          Broker logins, exchange keys, price-data keys and AI keys are stored encrypted (AES-256) in the data folder and never sent back to the browser.
          {names ? ` ${names.length} AI key${names.length === 1 ? '' : 's'} in the vault.` : ''} Keep the data folder private: its <code>secret.key</code> file unlocks them.
        </div>
      </div>
      <div>
        <div className="label">What leaves this computer</div>
        <div className="muted" style={{ fontSize: 12.5, marginBottom: 8 }}>Your journal, trades, notes and screenshots stay in your data folder. There is no account, no analytics and no tracking. The only outside connections are the ones below — each only when you use that feature:</div>
        <ul className="cx-rules">{LEAVES.map(([k, v]) => <li key={k}><b style={{ color: 'var(--fg)', fontWeight: 600 }}>{k}:</b> {v}</li>)}</ul>
      </div>
      <div>
        <div className="label">Using it away from home</div>
        <ul className="cx-rules">
          <li><b style={{ color: 'var(--fg)', fontWeight: 600 }}>Tailscale (easiest, private):</b> install Tailscale on the computer running the journal and on your phone, sign in to both with the same account, then run <code>npm run phone:https</code> (or <code>tailscale serve --bg 5173</code>). Open the https://…ts.net address on your phone. Nothing is exposed to the internet.</li>
          <li><b style={{ color: 'var(--fg)', fontWeight: 600 }}>Cloudflare Tunnel (public address):</b> with a domain on Cloudflare, run <code>cloudflared tunnel --url http://localhost:5173</code> (quick test) or set up a named tunnel, and put Cloudflare Access in front of it. Always set a password first.</li>
          <li>Never forward the journal’s port on your router.</li>
        </ul>
        <div className="muted" style={{ fontSize: 12.5 }}>Step-by-step guide: <code>docs/remote-access.md</code> in the project folder.</div>
      </div>
    </div>
  );
}

const PLATFORM_IDS = ['roninflowx', 'atas', 'ninjatrader', 'quantower', 'sierrachart', 'metatrader', 'ctrader'];
const PLATFORM_NAMES = { roninflowx: 'RoninFlowX', atas: 'ATAS', ninjatrader: 'NinjaTrader', quantower: 'Quantower', sierrachart: 'Sierra Chart', metatrader: 'MetaTrader', ctrader: 'cTrader', other: 'Other tools (webhook)' };

function Prices() {
  const mine = usePlatform();
  const toast = useToast();
  const [cfg, setCfg] = useState(null);
  const [keys, setKeys] = useState({ databentoKey: '', polygonKey: '' });
  const [busy, setBusy] = useState(false);
  const load = () => fetch('/api/candles/config').then(jsonOf).then(setCfg).catch(() => setCfg(false));
  useEffect(() => { load(); }, []);
  const save = async (patch) => {
    setBusy(true);
    try {
      const r = await fetch('/api/candles/config', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ yahoo: cfg.yahoo, ...patch }) });
      setCfg(await jsonOf(r)); setKeys({ databentoKey: '', polygonKey: '' }); toast('Price data settings saved');
    } catch { toast('Couldn’t save'); }
    setBusy(false);
  };
  if (cfg === null) return <div className="muted">Loading…</div>;
  if (cfg === false) return <div className="muted">The journal server isn’t reachable, so price data can’t be configured from here.</div>;
  return (
    <div className="col gap16">
      <div className="muted" style={{ fontSize: 13 }}>The execution charts in your diary need 1-minute price bars. Pick where they come from — the first one that has the symbol is used, and every day is saved so it’s only fetched once.</div>
      <div className="panel col gap6" style={{ padding: 14 }}>
        <div className="row between gap8" style={{ flexWrap: 'wrap' }}>
          <b style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>1 · Your platform add-on</b>
          <div className="row gap8" style={{ marginInlineStart: 'auto' }}>
            {cfg.addon && (cfg.addonSymbols?.length ? <span className="badge pos-soft"><Check size={12} /> Receiving · {cfg.addonSymbols.length} symbol{cfg.addonSymbols.length === 1 ? '' : 's'}</span> : <span className="badge neutral">On · waiting for bars</span>)}
            <Switch on={!!cfg.addon} onChange={(v) => save({ addon: v })} />
          </div>
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>Your own data feed, free and private. {mine.isAtas ? 'The ATAS indicator sends the bars of the chart it’s on (keep it on a 1-minute chart).' : `${mine.Name} loads the 1-minute bars for each day you traded from its data connection and sends them while it’s open.`}{mine.id !== 'roninflowx' && ' Update an older add-on to get this.'} Other tools can POST bars to <code>/api/candles/ingest</code> with your webhook token.{!cfg.addon && <> <b style={{ color: 'var(--fg)', fontWeight: 500 }}>Off:</b> charts don’t use bars from your platform, and the add-ons stop fetching them.</>}</div>
        {cfg.addon && (
          <div className="row gap8" style={{ flexWrap: 'wrap', marginTop: 4 }}>
            <span style={{ fontSize: 12.5 }}>Use bars from</span>
            <select className="input" style={{ width: 'auto', minWidth: 220, height: 32, fontSize: 12.5 }} value={cfg.addonSource || 'any'} disabled={busy} onChange={(e) => save({ addonSource: e.target.value })}>
              <option value="any">Any platform (the one with the most data)</option>
              {[...new Set([...PLATFORM_IDS, ...(cfg.addonSources || []).map((x) => x.id), ...(cfg.addonSource && cfg.addonSource !== 'any' ? [cfg.addonSource] : [])])].map((id) => {
                const got = (cfg.addonSources || []).find((x) => x.id === id);
                return <option key={id} value={id}>{PLATFORM_NAMES[id] || id}{got ? ` · ${got.symbols} symbol${got.symbols === 1 ? '' : 's'} received` : ''}</option>;
              })}
            </select>
            {cfg.addonSource && cfg.addonSource !== 'any' && <span className="muted" style={{ fontSize: 12 }}>Other platforms’ add-ons won’t fetch bars.</span>}
          </div>
        )}
        {cfg.addon && (
          <div className="row between gap8" style={{ flexWrap: 'wrap', marginTop: 6, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
            <div className="col gap4" style={{ flex: "1 1 300px" }}>
              <span style={{ fontSize: 12.5 }}>Send ticks around my trades too</span>
              <span className="muted" style={{ fontSize: 12 }}>
                In the background, the add-ons also send every trade (tick) from the hour before your first trade to the hour after your last, for the last {cfg.ticks?.days || 14} days — so replays of those days go tick by tick right away. A replay you’re watching always comes first. {cfg.ticks?.days > 100 ? 'RoninFlowX loads past days from Rithmic, newest first, while it is open and connected.' : mine.isAtas ? 'Needs Journal Sync 1.5.1 or newer, on a chart of that market.' : mine.id === 'roninflowx' ? 'RoninFlowX needs to be open and connected.' : 'Needs this release’s add-on.'}
                {cfg.ticks?.none > 0 && ` ${cfg.ticks.none} more ${cfg.ticks.none === 1 ? 'hour isn’t' : 'hours aren’t'} available from the data feed.`}
                {cfg.ticks?.why && ` RoninFlowX says: ${cfg.ticks.why}.`}
              </span>
            </div>
            <div className="row gap8">
              {cfg.autoTicks !== false && cfg.ticks?.hours > 0 && <span className={`badge ${cfg.ticks.have >= cfg.ticks.hours ? 'pos-soft' : 'neutral'}`}>{cfg.ticks.have >= cfg.ticks.hours ? <><Check size={12} /> All {cfg.ticks.hours} hours saved</> : `${cfg.ticks.have} of ${cfg.ticks.hours} hours saved`}</span>}
              <Switch on={cfg.autoTicks !== false} disabled={busy} onChange={(v) => save({ autoTicks: v })} />
            </div>
          </div>
        )}
      </div>
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between gap8" style={{ flexWrap: 'wrap' }}>
          <b style={{ fontWeight: 600 }}>2 · Databento <span className="muted" style={{ fontWeight: 400 }}>— CME futures</span></b>
          <div className="row gap8" style={{ marginInlineStart: 'auto' }}>
            {cfg.databento && <span className="badge pos-soft"><Check size={12} /> Key saved</span>}
            <span title={cfg.databento ? '' : 'Save a key first'}><Switch on={!!cfg.databento && cfg.useDatabento} disabled={!cfg.databento || busy} onChange={(v) => save({ useDatabento: v })} /></span>
          </div>
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>Licensed CME Globex 1-minute bars with your own key (pay-as-you-go; new accounts get free credit). <a className="accent" href="https://databento.com/signup" target="_blank" rel="noreferrer">Get a key <ExternalLink size={11} /></a></div>
        <div className="row gap8"><input className="input grow" type="password" autoComplete="off" placeholder={cfg.databento ? 'Saved — paste a new key to replace' : 'db-…'} value={keys.databentoKey} onChange={(e) => setKeys((k) => ({ ...k, databentoKey: e.target.value }))} /><button className="btn" disabled={busy || !keys.databentoKey} onClick={() => save({ databentoKey: keys.databentoKey })}>Save</button>{cfg.databento && <button className="btn" disabled={busy} onClick={() => save({ databentoKey: '' })}>Remove</button>}</div>
      </div>
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between gap8" style={{ flexWrap: 'wrap' }}>
          <b style={{ fontWeight: 600 }}>3 · Polygon <span className="muted" style={{ fontWeight: 400 }}>— stocks, crypto, forex</span></b>
          <div className="row gap8" style={{ marginInlineStart: 'auto' }}>
            {cfg.polygon && <span className="badge pos-soft"><Check size={12} /> Key saved</span>}
            <span title={cfg.polygon ? '' : 'Save a key first'}><Switch on={!!cfg.polygon && cfg.usePolygon} disabled={!cfg.polygon || busy} onChange={(v) => save({ usePolygon: v })} /></span>
          </div>
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}>1-minute bars with your own key (free tier available). <a className="accent" href="https://polygon.io/dashboard/signup" target="_blank" rel="noreferrer">Get a key <ExternalLink size={11} /></a></div>
        <div className="row gap8"><input className="input grow" type="password" autoComplete="off" placeholder={cfg.polygon ? 'Saved — paste a new key to replace' : 'API key'} value={keys.polygonKey} onChange={(e) => setKeys((k) => ({ ...k, polygonKey: e.target.value }))} /><button className="btn" disabled={busy || !keys.polygonKey} onClick={() => save({ polygonKey: keys.polygonKey })}>Save</button>{cfg.polygon && <button className="btn" disabled={busy} onClick={() => save({ polygonKey: '' })}>Remove</button>}</div>
      </div>
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between">
          <b style={{ fontWeight: 600 }}>4 · Yahoo Finance <span className="muted" style={{ fontWeight: 400 }}>— opt-in</span></b>
          <Switch on={!!cfg.yahoo} onChange={(v) => save({ yahoo: v })} />
        </div>
        <div className="muted" style={{ fontSize: 12.5 }}><TriangleAlert size={12} style={{ verticalAlign: -2 }} /> Yahoo’s chart feed is unofficial and not licensed for use in other apps — it can stop working at any time and you use it at your own risk. Continuous front-month futures only; 1-minute bars for the last 30 days.</div>
      </div>
    </div>
  );
}

/** The built-in journal's sync with a standalone RoninFlow: who has what, the last good sync, and conflicts to settle. */
function PairSync() {
  const toast = useToast();
  const { storage } = useStore();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const read = () => fetch('/api/pair', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => live && setSt(j)).catch(() => {});
    read(); const id = setInterval(read, 5000);
    return () => { live = false; clearInterval(id); };
  }, []);
  const pick = async (id, side) => {
    setBusy(true);
    try { const j = await (await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, side }) })).json(); if (j.status) setSt(j.status); toast(j.ok ? 'Both journals now have that version' : j.error); } catch { toast('The journal didn’t answer'); }
    setBusy(false);
  };
  const show = (v) => (v == null || v === '' ? '(empty)' : typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ').trim().slice(0, 400) || '(empty)' : JSON.stringify(v).slice(0, 400));
  const clashes = storage.clashes || [];
  if ((!st || st.available === false) && !clashes.length) return null;
  return (
    <>
      {st && st.available !== false && <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between"><b style={{ fontWeight: 600 }}>Sync with the standalone journal</b><span className={st.on ? (st.conflicts.length ? 'warn' : 'pos') : 'muted'} style={{ fontSize: 12.5 }}>{st.status}</span></div>
        {!st.on ? <div className="muted" style={{ fontSize: 12.5 }}>Off. Turn it on in RoninFlowX: RoninFlow Suite settings, Sync with standalone RoninFlow.</div> : <>
          <div className="muted" style={{ fontSize: 12.5 }}>This is the built-in journal, and it saves on its own. {st.okAt ? `Both matched at ${fmtTime12(new Date(st.okAt))} on ${fmtDate(todayOf(st.okAt))}.` : 'No complete sync yet since RoninFlowX started.'}{st.missing > 0 ? ` ${st.missing} picture${st.missing === 1 ? ' is' : 's are'} missing from both.` : ''}</div>
          {st.conflicts.map((c) => (
            <div key={c.id} className="pair-clash">
              <b>{c.name}</b>
              <div><span className="muted">Built-in</span><p>{show(c.left)}</p><button className="btn xs" disabled={busy} onClick={() => pick(c.id, 'left')}>Keep this one</button></div>
              <div><span className="muted">Standalone</span><p>{show(c.right)}</p><button className="btn xs" disabled={busy} onClick={() => pick(c.id, 'right')}>Keep this one</button></div>
            </div>
          ))}
          {st.snapshots?.length > 0 && <div className="muted" style={{ fontSize: 12 }}>Before a sync changes anything, a copy of both journals is saved. The newest {st.snapshots.length} are in the sync folder next to your backups.</div>}
        </>}
      </div>}
      {clashes.length > 0 && <div className="panel col gap8" style={{ padding: 14 }}>
        <b style={{ fontWeight: 600 }}>Changed in two windows at once</b>
        <div className="muted" style={{ fontSize: 12.5 }}>This window’s version was kept. The other one is here until you reload, so you can copy anything you need.</div>
        {clashes.map((c, i) => <div key={i} className="pair-clash"><b>{c.path.at(-1)}</b><div><span className="muted">The other window</span><p>{show(c.theirs)}</p><button className="btn xs" onClick={() => navigator.clipboard?.writeText(c.theirs).then(() => toast('Copied'))}>Copy</button></div></div>)}
      </div>}
    </>
  );
}
const todayOf = (iso) => { const d = new Date(iso), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

function Backups() {
  const toast = useToast();
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const call = async (path, body) => {
    setBusy(true);
    try { const r = await fetch(`/api/system/${path}`, body !== undefined ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); setInfo(await jsonOf(r)); return true; } catch { setInfo(false); return false; } finally { setBusy(false); }
  };
  useEffect(() => { call('info'); }, []);
  if (info === null) return <div className="muted">Loading…</div>;
  if (info === false) return <div className="muted">The journal server isn’t reachable. In browser-only mode, use the user menu → Export backup.</div>;
  return (
    <div className="col gap16">
      <PairSync />
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between"><b style={{ fontWeight: 600 }}>Automatic daily backups</b><button className="btn xs" disabled={busy} onClick={async () => { if (await call('backup', {})) toast('Backup made'); }}><Archive size={12} /> Back up now</button></div>
        <div className="muted" style={{ fontSize: 12.5 }}>A copy of your journal (and your connections) is saved every day in <code>{info.dataDir}/backups</code>. Copy that folder to another drive or cloud storage now and then.</div>
        <div className="row gap8" style={{ fontSize: 13 }}>Keep the last <input className="input" type="number" min="1" style={{ width: 80, height: 30 }} defaultValue={info.keep} onBlur={(e) => Number(e.target.value) !== info.keep && call('settings', { keep: Number(e.target.value) })} /> days</div>
        <div className="set-list">
          {info.backups.length === 0 && <div className="muted" style={{ fontSize: 12.5 }}>No backups yet — the first one is made a minute after the journal starts.</div>}
          {info.backups.slice(0, 12).map((b) => (
            <div key={b.file} className="row between" style={{ fontSize: 13 }}>
              <span>{fmtDate(b.date)}</span><span className="muted">{(b.size / 1024).toFixed(0)} KB</span>
              <a className="btn xs" href={`/api/system/backups/${b.file}`} download><Download size={12} /> Download</a>
            </div>
          ))}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>To restore one: user menu → Restore backup, and choose the downloaded file.</div>
      </div>
      <div className="panel col gap8" style={{ padding: 14 }}>
        <div className="row between"><b style={{ fontWeight: 600 }}>Updates</b><span className="muted no-i18n" style={{ fontSize: 12.5 }}>You have v{info.version}</span></div>
        {info.updateAvailable
          ? <div className="col gap8">
              <div className="badge pos-soft" style={{ padding: '8px 10px', whiteSpace: 'normal' }}>Version {info.latest} is available. <a className="accent" href={info.updateUrl} target="_blank" rel="noreferrer">See what’s new</a></div>
              <button className="btn xs primary" style={{ alignSelf: 'flex-start' }} onClick={() => window.dispatchEvent(new Event('tj:open-update'))}><Download size={12} /> {info.update?.canAutoUpdate ? 'Update now' : 'How to update'}</button>
            </div>
          : <div className="muted" style={{ fontSize: 12.5 }}>{info.repo ? (info.checkedAt ? `Up to date · checked ${fmtDate(info.checkedAt)} ${fmtTime12(info.checkedAt)}` : 'Not checked yet.') : 'Update checks start once this copy knows where it was published (repository in package.json).'}</div>}
        <label className="row gap8" style={{ fontSize: 13 }}><Switch on={!!info.updateCheck} onChange={(v) => call('settings', { updateCheck: v })} /> Check for new versions once a day</label>
        {info.repo && <button className="btn xs" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => call('check-updates', {})}><RefreshCw size={12} /> Check now</button>}
        <div className="muted" style={{ fontSize: 12 }}>Updating: Docker — <code>docker compose pull && docker compose up -d</code>. Windows — run the new installer (your data is kept).</div>
      </div>
    </div>
  );
}

const CREDITS = [
  ['TradingView Lightweight Charts™', 'Apache-2.0', 'Execution charts. Copyright © TradingView, Inc. — the TradingView logo on the charts links to tradingview.com as the licence requires.', 'https://www.tradingview.com/lightweight-charts/'],
  ['React', 'MIT', 'User interface.', 'https://react.dev'],
  ['Lucide icons', 'ISC', 'Icons.', 'https://lucide.dev'],
  ['Inter typeface', 'SIL OFL 1.1', 'Default font, by Rasmus Andersson.', 'https://rsms.me/inter/'],
  ['Vite', 'MIT', 'Build tool.', 'https://vitejs.dev'],
];

function About() {
  return (
    <div className="col gap16">
      <div>
        <div style={{ fontSize: 16, fontWeight: 600 }}>RoninFlow</div>
        <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>A free, open-source trading journal you run yourself. Released under the MIT licence — use it, change it and share it. Not financial advice; trade at your own risk.</div>
      </div>
      <div>
        <div className="label">Built with</div>
        <div className="col gap6">
          {CREDITS.map(([name, lic, what, url]) => (
            <div key={name} className="row gap8" style={{ fontSize: 13, alignItems: 'baseline' }}>
              <a className="accent no-i18n" href={url} target="_blank" rel="noreferrer" style={{ minWidth: 210 }}>{name}</a>
              <span className="badge neutral no-i18n" style={{ fontSize: 11 }}>{lic}</span>
              <span className="muted">{what}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>Trademarks belong to their owners. RoninFlow is not affiliated with any broker, prop firm, exchange, platform or data provider it connects to. Full licence texts: LICENSE and NOTICE.md in the project folder.</div>
    </div>
  );
}
