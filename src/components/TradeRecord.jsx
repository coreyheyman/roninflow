// The parts of a trade's record that explain it: the plan as written, the rule check, decisions, how sure a screenshot's
// place is, and the order trail.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRightLeft, CalendarDays, Check, Columns2, Plus, Trash, X } from 'lucide-react';
import { useStore } from '../store/store';
import { Modal, ModalHead, Money, Popover, Private, useToast } from './ui';
import { stillConverted } from '../lib/fx';
import { shotSrc } from '../lib/shotMatch';
import { closeDay, fmtDate, fmtDateTime, fmtPx, fmtTime12, wallClock } from '../lib/stats';
import { fetchOrders } from '../lib/orderTrail';
import { CAUSE_TEXT, canMoveToDay, exitCause, orderTrail, plannedWhen, setShotRole, shotKey, shotPair, shotRole } from '../lib/tradeRecord';
import { adherence, newCheck, riskOfTrade, versionAt } from '../lib/playbookRecord';
import { linkedTrades, rollOf } from '../lib/linkedTrades';
import { useMacro, FLAGS } from '../lib/macro';
import { eventsFor, headlinesFor, spansOf } from '../lib/eventLinks';
import { NEWS_MARKETS, newsMarketOf } from '../lib/newsRules';
import { IS_DEMO } from '../lib/demoMode';
import { IS_VIEWER } from '../lib/shareMode';

const stamp = (iso) => fmtDateTime(wallClock(iso));

/** Thesis and invalidation, with when they were written. */
export function PlanFields({ t, up }) {
  const row = (k, label, hint) => {
    const w = t.planned?.[k], when = plannedWhen(t, k);
    return (
      <div className="field" key={k}>
        <label className="label">{label}</label>
        <textarea className="textarea" style={{ minHeight: 56 }} value={t[k] || ''} onChange={(e) => up({ [k]: e.target.value })} placeholder={hint} />
        {w && <span className={when === 'after' ? 'warn' : 'muted'} style={{ fontSize: 12, marginTop: 5 }}>
          Written {stamp(w.first)}, {when === 'before' ? 'before the entry' : when === 'during' ? 'while the trade was open' : 'after the trade closed'}{w.orig !== undefined ? `. Changed ${stamp(w.last)}` : ''}
        </span>}
        {w?.orig !== undefined && <details className="rec-orig"><summary>First wording</summary><p>{w.orig}</p></details>}
      </div>
    );
  };
  return <>{row('thesis', 'Why this trade', 'What did you expect to happen, and why?')}{row('invalidation', 'What would prove it wrong', 'The price or event that ends the idea')}</>;
}

/** Notes made while a trade was on, each with its own time. */
export function Decisions({ t, up }) {
  const [text, setText] = useState('');
  const list = t.decisions || [];
  const add = () => { if (!text.trim()) return; up({ decisions: [...list, { at: new Date().toISOString(), text: text.trim() }] }); setText(''); };
  return (
    <div className="field">
      <label className="label">Decisions <span className="muted" style={{ fontWeight: 400 }}>held overnight, moved the stop, took some off</span></label>
      {list.map((d, i) => <div key={i} className="rec-line"><span className="muted">{stamp(d.at)}</span><span className="grow">{d.text}</span><button className="icon-btn" title="Remove" onClick={() => up({ decisions: list.filter((_, j) => j !== i) })}><Trash size={12} /></button></div>)}
      {!IS_VIEWER && <div className="row gap6"><input className="input" value={text} placeholder="What did you decide, and why?" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} /><button className="btn sm" disabled={!text.trim()} onClick={add}><Plus size={13} /> Add</button></div>}
    </div>
  );
}

/** The strategy's rules as they stood at the entry, ticked off for this trade. */
export function RuleCheck({ t, up }) {
  const { state } = useStore();
  const s = state.strategies.find((x) => x.id === t.strategyId);
  const saved = t.ruleCheck?.sid === t.strategyId ? t.ruleCheck : null;
  if (!s && !saved) return null;
  const check = saved || newCheck(s, t);
  const now = s ? versionAt(s, '9999').v : check.v, score = adherence(check), risk = riskOfTrade(t);
  const set = (i, ok) => up({ ruleCheck: { ...check, rules: check.rules.map((r, j) => (j === i ? { ...r, ok: r.ok === ok ? null : ok } : r)) } });
  return (
    <div className="field">
      <label className="label row between"><span>Did you follow the rules?{now > check.v && <span className="muted" style={{ fontWeight: 400 }}> judged by version {check.v}, in force at the entry</span>}</span>{score !== null && <b className={score === 100 ? 'pos' : 'warn'}>{Math.round(score)}%</b>}</label>
      {!check.rules.length && <span className="muted" style={{ fontSize: 12.5 }}>This strategy had no rules when you took the trade.</span>}
      {check.rules.map((r, i) => (
        <div key={i} className="rec-rule"><span className="badge neutral">{r.part}</span><span className="grow">{r.text}</span>
          <button type="button" className={`chip ${r.ok === true ? 'on' : ''}`} aria-pressed={r.ok === true} title="Followed" onClick={() => set(i, true)}><Check size={12} /></button>
          <button type="button" className={`chip blk ${r.ok === false ? 'neg-on' : ''}`} aria-pressed={r.ok === false} title="Broken" onClick={() => set(i, false)}><X size={12} /></button></div>
      ))}
      <div className="row gap6 wrap" style={{ marginTop: 8, fontSize: 12.5 }}><span className="muted">How good was the setup itself?</span>
        {[['A', 3], ['B', 2], ['C', 1]].map(([k, v]) => <button key={k} type="button" className={`chip ${check.quality === v ? 'on' : ''}`} onClick={() => up({ ruleCheck: { ...check, quality: check.quality === v ? 0 : v } })}>{k}</button>)}</div>
      {risk.planned !== null && <span className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>First stop risked <Money v={risk.planned} />, result {risk.r.toFixed(2)}R{risk.past > risk.planned * 0.1 && <b className="neg">. Lost <Money v={risk.past} /> more than that</b>}.</span>}
    </div>
  );
}

const ROLE = { stop: 'Stop', target: 'Target', exit: 'Exit order', entry: 'Entry order' };
/** Every recorded change to this trade's orders beside its fills, and what ended it. */
export function OrderTrail({ t }) {
  const { state } = useStore();
  const [got, setGot] = useState(null); // { id, events, since }
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || IS_VIEWER || IS_DEMO || !t.entry) return undefined;
    let live = true;
    const from = Date.parse(t.entry), to = Date.parse(t.exit || t.entry);
    // (one request covers at most 8 days: a longer hold shows its first and last days)
    const parts = to - from > 6 * 86400e3 ? [[from - 3600e3, from + 3 * 86400e3], [to - 3 * 86400e3, to + 60e3]] : [[from - 3600e3, to + 60e3]];
    Promise.all(parts.map(([a, b]) => fetchOrders({ from: a, to: b, account: t.accountId, symbol: t.symbol }))).then((l) => live && setGot({ id: t.id, events: l.flat(), since: l[0]?.since })).catch(() => live && setGot({ id: t.id, events: [] }));
    return () => { live = false; };
  }, [open, t.id, t.entry, t.exit, t.accountId, t.symbol]);
  const trail = useMemo(() => (got?.id === t.id ? orderTrail(t, got.events) : null), [got, t]);
  // the same trade on the other accounts, whether or not its review is shared with them
  const copies = useMemo(() => (open ? linkedTrades(t, state.trades, state.accounts.map((a) => a.id).filter((id) => id !== t.accountId)) : []), [open, t, state.trades, state.accounts]);
  if (IS_VIEWER || IS_DEMO) return null;
  const end = trail && trail.length > 2 ? exitCause(trail) : null;
  const say = (x) => (x.kind === 'in' ? `In: ${x.qty} at ${fmtPx(x.price)}` : x.kind === 'out' ? `Out at ${fmtPx(x.price)}` : `${ROLE[x.role]} ${x.kind === 'moved' ? `moved from ${fmtPx(x.from)} to ${fmtPx(x.price)}` : x.kind === 'resized' ? `changed from ${x.from} to ${x.qty}` : `${x.kind} ${x.kind === 'placed' ? `at ${fmtPx(x.price)}` : ''}`}`);
  return (
    <details className="rec-trail" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>What happened to the orders</summary>
      {open && !trail && <div className="muted">Reading…</div>}
      {trail && trail.length <= 2 && <div className="muted">No orders were recorded for this trade{got.since && Date.parse(t.entry) < got.since ? `. Recording began on ${fmtDate(wallClock(got.since))}` : ''}.</div>}
      {end && <p className={end.sure ? '' : 'muted'}>{end.text}</p>}
      {trail && trail.length > 2 && trail.map((x, i) => (
        <div key={i} className={`rec-line ${x.role === 'trade' ? 'fill' : ''}`}><span className="muted">{fmtTime12(wallClock(x.t)).replace(' ', `:${wallClock(x.t).slice(17, 19)} `)}</span><span className="grow">{say(x)}</span><span className="muted">{CAUSE_TEXT[x.by] || ''}</span></div>
      ))}
      {copies.length > 0 && <div style={{ marginTop: 10 }}><span className="muted">Same trade on other accounts</span>{copies.map((c) => {
        const d = Math.round((Date.parse(c.exit) - Date.parse(t.exit)) / 1000);
        return <div key={c.id} className="rec-line"><span className="grow">{state.accounts.find((a) => a.id === c.accountId)?.name || c.accountId}</span><span className="muted">{Number.isFinite(d) ? (d === 0 ? 'closed at the same second' : `closed ${Math.abs(d) < 120 ? `${Math.abs(d)} s` : `${Math.round(Math.abs(d) / 60)} min`} ${d > 0 ? 'later' : 'earlier'}`) : 'still open'}</span><Money v={c.pnl} colored /></div>;
      })}</div>}
    </details>
  );
}

/** The other half of a position moved to the next contract month. Both stay separate trades. */
/** What the file said, for a trade changed from another currency. */
export function FxLine({ t }) {
  if (!stillConverted(t)) return null;
  const { fx } = t;
  return <div className="muted" style={{ fontSize: 12.5 }}>Recorded as <Private>{fx.pnl.toFixed(2)} {fx.code}</Private>, changed to dollars at 1 {fx.code} = {fx.rate} USD on {fmtDate(fx.day)}.</div>;
}

export function RollLink({ t }) {
  const { state } = useStore();
  const { from, to } = useMemo(() => rollOf(t, state.trades), [t, state.trades]);
  if (!from && !to) return null;
  const line = (x, word, when) => x && <div className="rec-line"><span className="grow">{word} {x.symbol}, {when}</span><Money v={x.pnl} colored /></div>;
  return (
    <div className="rec-trail">
      {line(from, 'Rolled from', from && `closed ${fmtDateTime(from.exit)}`)}
      {line(to, 'Rolled into', to && `opened ${fmtDateTime(to.entry)}`)}
      <div className="rec-line"><span className="grow muted">Together with this trade</span><Money v={(from?.pnl || 0) + (Number(t.pnl) || 0) + (to?.pnl || 0)} colored /></div>
    </div>
  );
}

/** Releases and headlines this trade lived through. Headlines count from when they reached this journal. */
export function AroundTrade({ t }) {
  const [open, setOpen] = useState(false);
  if (IS_VIEWER || IS_DEMO || !t.entry) return null;
  return (
    <details className="rec-trail" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>News and releases around this trade</summary>
      {open && <AroundList key={t.id} t={t} />}
    </details>
  );
}
function AroundList({ t }) {
  const spans = useMemo(() => spansOf(t), [t]);
  const day = (ms) => new Date(ms).toISOString().slice(0, 10);
  const [a, b] = [spans[0], spans[spans.length - 1]];
  const ev = useMacro(a ? `/api/macro/calendar?from=${day(a[0])}&to=${day(a[1])}` : null), ev2 = useMacro(spans.length > 1 ? `/api/macro/calendar?from=${day(b[0])}&to=${day(b[1])}` : null);
  const hours = (s) => Math.min(72, Math.ceil((s[1] - s[0]) / 3600e3));
  const nw = useMacro(a ? `/api/macro/news/flow?hours=${hours(a)}&at=${a[1]}` : null), nw2 = useMacro(spans.length > 1 ? `/api/macro/news/flow?hours=${hours(b)}&at=${b[1]}` : null);
  const market = newsMarketOf(t.symbol);
  const ccys = [...new Set(['USD', NEWS_MARKETS[market]?.ccy].filter(Boolean))];
  const rows = useMemo(() => {
    const evs = [...new Map([...(ev.data?.events || []), ...(ev2.data?.events || [])].map((e) => [e.id, e])).values()];
    const its = [...new Map([...(nw.data?.items || []), ...(nw2.data?.items || [])].map((x) => [x.id, x])).values()];
    return [...eventsFor(t, evs, spans, ccys).map(({ e }) => ({ at: Date.parse(e.t), e })), ...headlinesFor(its, spans, market).slice(-12).map((x) => ({ at: x.seen || x.t, x }))].sort((p, q) => p.at - q.at);
  }, [ev.data, ev2.data, nw.data, nw2.data, t, spans]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!a) return <div className="muted">This trade’s times don’t add up, so nothing can be matched to it.</div>;
  if ((ev.loading && !ev.data) || (nw.loading && !nw.data)) return <div className="muted">Looking…</div>;
  return (
    <>
      {spans.length > 1 && <p className="muted">A long hold: this covers its first and last three days.</p>}
      {!rows.length && <div className="muted">No important releases or headlines from half an hour before the entry until the exit{nw.data?.items?.length ? '' : ' (no headlines are kept from then)'}.</div>}
      {rows.map(({ at, e, x }) => {
        const w = wallClock(new Date(at));
        return (
          <div key={e?.id || x.id} className="rec-line">
            <span className="muted">{w.slice(0, 10) !== String(t.entry).slice(0, 10) ? `${fmtDate(w).replace(/, \d+$/, '')}, ` : ''}{fmtTime12(w)}</span>
            <span className="grow">{e ? <><b>{FLAGS[e.ccy] || e.ccy} {e.title}</b>{e.actual ? ` ${e.actual}` : ''}{e.forecast ? <span className="muted"> forecast {e.forecast}</span> : ''}</> : <span title={x.title}>{x.title.length > 150 ? `${x.title.slice(0, 147)}…` : x.title}</span>}</span>
            <span className="muted">{at < spans[0][0] + 30 * 60e3 ? 'before entry' : 'while open'}</span>
          </div>
        );
      })}
    </>
  );
}

/** When a picture was taken, whether its place is certain, and a way to put it on another trade. */
export function ShotFacts({ t, shot }) {
  const { state, storage, moveShot, moveShotToDay, updateTrade } = useStore();
  const toast = useToast();
  const key = shotKey(shot), info = t.shotInfo?.[key], day = closeDay(t);
  const near = useMemo(() => state.trades.filter((x) => x.id !== t.id && (closeDay(x) === day || String(x.entry).slice(0, 10) === String(t.entry).slice(0, 10)))
    .sort((a, b) => Number((info?.doubt?.others || []).includes(b.id)) - Number((info?.doubt?.others || []).includes(a.id)) || a.entry.localeCompare(b.entry)), [state.trades, t, day, info]);
  if (IS_VIEWER) return null;
  const role = shotRole(t, shot), entryDay = String(t.entry).slice(0, 10);
  // A picture you just added gets its lasting name once the journal has saved it.
  const saving = storage?.mode === 'server' && /^data:/.test(shotSrc(shot) || '');
  return (
    <div className="shot-facts">
      <span className="muted" title={info?.name || ''}>{info?.at ? `Taken ${fmtTime12(wallClock(info.at))}` : 'Added by hand'}</span>
      {!saving && <span className="shot-role" role="group" aria-label="What this picture shows">{[['before', 'Before'], ['after', 'After']].map(([v, l]) => <button key={v} type="button" aria-pressed={role === v} className={role === v ? 'on' : ''} title={`The chart ${v} the trade`} onClick={() => updateTrade(t.id, (x) => setShotRole(x, shot, role === v ? 'none' : v))}>{l}</button>)}</span>}
      {!saving && (near.length > 0 || canMoveToDay(shot)) && <Popover portal align="right" width={280} trigger={({ toggle }) => <button className="btn xs" title="Put it on another trade or on the day" onClick={toggle}><ArrowRightLeft size={11} /> Move</button>}>
        {(close) => <div style={{ maxHeight: 260, overflow: 'auto' }}>{canMoveToDay(shot) && <button className="pop-item" onClick={() => { moveShotToDay(t.id, shot, entryDay); close(); toast(`Moved to your diary, ${fmtDate(entryDay)}`); }}><CalendarDays size={14} /><span className="grow">Diary, {fmtDate(entryDay)}</span></button>}{near.map((x) => <button key={x.id} className="pop-item" onClick={() => { moveShot(t.id, x.id, shot); close(); toast('Screenshot moved'); }}><span className="grow">{fmtTime12(x.entry)} {x.symbol} {x.direction}<br /><span className="muted" style={{ fontSize: 11.5 }}>{state.accounts.find((a) => a.id === x.accountId)?.name || x.accountId}</span></span><Money v={x.pnl} colored /></button>)}</div>}
      </Popover>}
      {info?.doubt && <div className="warn" style={{ width: '100%' }}>Check this one. {info.doubt.why} <button className="btn xs" onClick={() => updateTrade(t.id, (x) => ({ shotInfo: { ...x.shotInfo, [key]: { ...info, doubt: null } } }))}>It’s right</button></div>}
    </div>
  );
}

/** The chart before the trade next to the chart after it. */
export function BeforeAfter({ t }) {
  const [open, setOpen] = useState(false);
  const pair = useMemo(() => shotPair(t), [t]);
  if (!pair) return null;
  const at = (s) => { const w = t.shotInfo?.[shotKey(s)]?.at; return w ? fmtTime12(wallClock(w)) : null; };
  return (
    <>
      <button className="btn xs" data-edit type="button" onClick={() => setOpen(true)}><Columns2 size={13} /> Before and after</button>
      {open && createPortal(
        <Modal open onClose={() => setOpen(false)} width={1400}>
          <ModalHead title="Before and after" sub={`${t.symbol} ${t.direction}, ${fmtDate(t.entry)}`} onClose={() => setOpen(false)} />
          <div className="modal-body ba">
            {[['Before', pair.before, `In at ${fmtPx(t.entryPrice)}, ${fmtTime12(t.entry)}`], ['After', pair.after, `Out at ${fmtPx(t.exitPrice)}, ${fmtTime12(t.exit)}`]].map(([l, s, fact]) => (
              <figure key={l}><figcaption><b>{l}</b><span className="muted">{at(s) ? `Taken ${at(s)}. ` : ''}{fact}</span></figcaption><a href={shotSrc(s)} target="_blank" rel="noreferrer" title="Open at full size"><img src={shotSrc(s)} alt={`Chart ${l.toLowerCase()} the trade`} /></a></figure>
            ))}
          </div>
          <div className="modal-foot"><span>Result <Money v={t.pnl} colored /></span><div className="grow" /><button className="btn" onClick={() => setOpen(false)}>Close</button></div>
        </Modal>, document.body)}
    </>
  );
}
