// Dashboard widgets for Daily Diary mental-state analytics:
//   1. MoodPerfWidget     — P&L, win rate, avg trade, and edge blockers by pre-mood / sleep / focus / mood after / execution
//   2. MoodTimelineWidget — Daily pre vs. post mood (or sleep/focus/exec) trend overlaid with daily P&L bars
import { useMemo, useState } from 'react';
import { Private, Seg, useSize } from './ui';
import { fmtDate, fmtMoney, fmtShortDate, pfText } from '../lib/stats';
import {
  FACTOR_LIST,
  MOOD_EMOJIS,
  MOOD_NAMES,
  moodBreakdown,
  moodTimeline,
} from '../lib/moodStats';

const compactMoney = (v) => {
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '+';
  if (a >= 10000) return `${s}$${(a / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (a >= 1000) return `${s}$${(a / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `${s}$${Math.round(a)}`;
};

const axisMoney = (v) => {
  if (v === 0) return '$0';
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  return a >= 1000 ? `${s}$${(a / 1000).toFixed(a >= 10000 ? 0 : 1).replace(/\.0$/, '')}k` : `${s}$${Math.round(a)}`;
};

const emojiFor = (v) => (v ? MOOD_EMOJIS[Math.max(0, Math.min(4, Math.round(v) - 1))] : '');

/** Performance (P&L, win rate, avg trade, edge blockers) grouped by a 1–5 diary rating. */
export function MoodPerfWidget({ item, c }) {
  const { trades, state } = c;
  const factorKey = item.opts?.factor || 'mood';
  const metric = item.opts?.metric || 'pnl';

  const data = useMemo(() => moodBreakdown(trades, state.diary, factorKey), [trades, state.diary, factorKey]);
  const { factor, rows, loggedDays, unloggedDays, compare } = data;

  const valOf = (r) => (metric === 'winRate' ? r.winRate : metric === 'avgTrade' ? r.avgTrade : metric === 'blockers' ? r.blockers : r.net);
  const maxAbs = Math.max(1, ...rows.map((r) => (r.days ? Math.abs(valOf(r)) : 0)));
  const diverging = metric === 'pnl' || metric === 'avgTrade';

  return (
    <div className="panel wpanel moodw">
      <div className="panel-head cchart-head">
        <div className="card-title truncate">Mental State vs Performance</div>
        <div className="row gap6 cchart-ctl">
          <Seg
            value={factorKey}
            onChange={(v) => c.setOpt(item.id, 'factor', v)}
            options={FACTOR_LIST.map((f) => ({ value: f.key, label: f.label, title: f.fullLabel }))}
          />
          <Seg
            value={metric}
            onChange={(v) => c.setOpt(item.id, 'metric', v)}
            options={[
              { value: 'pnl', label: '$', title: 'Net P&L' },
              { value: 'winRate', label: '%', title: 'Win rate' },
              { value: 'avgTrade', label: 'Avg', title: 'Average trade (expectancy)' },
              { value: 'blockers', label: '!', title: 'Edge blockers flagged' },
            ]}
          />
        </div>
      </div>

      <div className="wbody moodw-body">
        {loggedDays === 0 ? (
          <div className="w-empty col gap8">
            <div>No {factor.fullLabel.toLowerCase()} ratings logged in this view yet.</div>
            <a className="btn xs" href="#/diary">Open Daily Diary</a>
          </div>
        ) : (
          <>
            <div className="moodw-rows">
              {rows.map((r) => {
                const v = valOf(r);
                const empty = r.days === 0;
                const pct = empty ? 0 : metric === 'winRate' ? Math.min(100, Math.max(0, v)) : Math.min(100, (Math.abs(v) / maxAbs) * 100);
                const tone = empty ? '' : metric === 'blockers' ? (v > 0 ? 'warn' : 'pos') : metric === 'winRate' ? (v >= 50 ? 'pos' : 'neg') : (v >= 0 ? 'pos' : 'neg');
                const tip = empty
                  ? `${r.label}: no sessions logged`
                  : `${r.label}\n${r.days} session${r.days === 1 ? '' : 's'} · ${r.trades} trade${r.trades === 1 ? '' : 's'} · ${r.winRate.toFixed(1)}% win rate\nNet P&L: ${fmtMoney(r.net, { sign: true })} (${fmtMoney(r.avgDay, { sign: true })}/day)\nAvg trade: ${fmtMoney(r.avgTrade, { sign: true })} · PF: ${pfText(r.profitFactor)}${r.blockers ? `\nEdge blockers: ${r.blockers} (${r.flaggedTrades} flagged trade${r.flaggedTrades === 1 ? '' : 's'})` : ''}`;

                return (
                  <div key={r.rating} className={`moodw-row ${empty ? 'empty' : ''}`} title={tip}>
                    <div className="moodw-lbl">
                      {factor.kind === 'mood' ? (
                        <>
                          <span className="moodw-emo">{MOOD_EMOJIS[r.rating - 1]}</span>
                          <span className="truncate">{MOOD_NAMES[r.rating - 1]}</span>
                        </>
                      ) : (
                        <span className="moodw-stars">{'★'.repeat(r.rating)}<i className="muted2">{'★'.repeat(5 - r.rating)}</i></span>
                      )}
                    </div>

                    <div className={`moodw-track ${diverging ? 'div' : ''}`}>
                      {diverging ? (
                        <>
                          <div className="moodw-half neg-h">{!empty && v < 0 && <i className="neg" style={{ width: `${pct}%` }} />}</div>
                          <div className="moodw-zero" />
                          <div className="moodw-half pos-h">{!empty && v >= 0 && <i className="pos" style={{ width: `${pct}%` }} />}</div>
                        </>
                      ) : (
                        <>
                          {metric === 'winRate' && <div className="moodw-mid" />}
                          {!empty && <i className={`one ${tone}`} style={{ width: `${Math.max(2, pct)}%` }} />}
                        </>
                      )}
                    </div>

                    <div className="moodw-val">
                      <b className={tone}>
                        {empty ? '—' : metric === 'pnl' || metric === 'avgTrade'
                          ? <Private>{fmtMoney(v, { sign: true, dp: Math.abs(v) >= 100 ? 0 : 2 })}</Private>
                          : metric === 'winRate' ? `${Math.round(v)}%`
                            : `${v}`}
                      </b>
                      <span className="muted">
                        {empty ? '0d' : metric === 'blockers'
                          ? `${r.days}d · ${Math.round(r.blockerRate)}%`
                          : `${r.days}d · ${r.trades}t${r.blockers > 0 ? ` · ${r.blockers}!` : ''}`}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="moodw-foot">
              {compare ? (
                <span className="moodw-insight">
                  <b>4–5</b> <Private className={compare.high.avgDay >= 0 ? 'pos' : 'neg'}>{compactMoney(compare.high.avgDay)}/day</Private>
                  <span className="muted"> ({Math.round(compare.high.winRate)}%)</span>
                  <span className="muted"> vs </span>
                  <b>1–2</b> <Private className={compare.low.avgDay >= 0 ? 'pos' : 'neg'}>{compactMoney(compare.low.avgDay)}/day</Private>
                  <span className="muted"> ({Math.round(compare.low.winRate)}%)</span>
                  <span className="muted" title={`${compare.high.days} days rated 4–5 and ${compare.low.days} rated 1–2.${compare.hours ? ' You also started at different times of day, which can explain part of it.' : ''}${data.lateDays ? ` ${data.lateDays} were rated after the first trade.` : ''}`}> · {compare.strength === 'few' ? `only ${compare.high.days} and ${compare.low.days} days, too few to say` : compare.strength === 'even' ? 'within your normal swings' : 'larger than your normal swings'}{compare.hours ? ' · different start times' : ''}</span>
                </span>
              ) : (
                <span className="muted">{loggedDays} logged session{loggedDays === 1 ? '' : 's'}</span>
              )}
              {unloggedDays > 0 && <span className="muted" title="Days without a rating are left out, not counted as neutral">{unloggedDays} not rated</span>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Daily mood (pre vs post) or sleep/focus/execution trend overlaid on daily P&L bars. Click any day to open its diary. */
export function MoodTimelineWidget({ item, c }) {
  const { trades, state, range, openDay } = c;
  const view = item.opts?.view === 'prep' ? 'prep' : 'mood';
  const [ref, { w, h }] = useSize();
  const [hover, setHover] = useState(null);

  const tl = useMemo(() => moodTimeline(trades, state.diary, range), [trades, state.diary, range]);
  const { points, hasAnyMood, hasAnyPrep, summary } = tl;
  const hasData = view === 'mood' ? hasAnyMood : hasAnyPrep;

  const W = Math.max(220, w || 0);
  const H = Math.max(140, h || 0);
  const hasPnl = points.some((p) => p.net != null);
  const pad = { l: 34, r: hasPnl ? 50 : 14, t: 12, b: 24 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const band = points.length ? iw / points.length : iw;
  const xAt = (i) => pad.l + (i + 0.5) * band;
  const yRating = (r) => pad.t + ih - ((r - 1) / 4) * ih;

  const maxPnl = Math.max(1, ...points.map((p) => (p.net != null ? Math.abs(p.net) : 0)));
  const yPnl = (v) => pad.t + ih / 2 - (v / (maxPnl * 1.15)) * (ih / 2);
  const yZero = pad.t + ih / 2;
  const barW = Math.max(3, Math.min(24, band * 0.62));
  const every = Math.max(1, Math.ceil(points.length / Math.max(1, Math.floor(iw / 58))));

  const smoothSeg = (pts) => {
    if (pts.length < 2) return '';
    const n = pts.length;
    const d = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0] || 1;
      d.push((pts[i + 1][1] - pts[i][1]) / dx);
    }
    const m = new Array(n).fill(0);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else m[i] = (d[i - 1] + d[i]) / 2;
    }
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const h2 = a * a + b * b;
      if (h2 > 9) {
        const t = 3 / Math.sqrt(h2);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
    let out = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const dx = (pts[i + 1][0] - pts[i][0]) / 3;
      const c1x = pts[i][0] + dx;
      const c1y = pts[i][1] + m[i] * dx;
      const c2x = pts[i + 1][0] - dx;
      const c2y = pts[i + 1][1] - m[i + 1] * dx;
      out += `C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
    }
    return out;
  };

  const linePath = (key) => {
    const segs = [];
    let cur = [];
    for (let i = 0; i < points.length; i++) {
      const v = points[i][key];
      if (v != null) cur.push([xAt(i), yRating(v)]);
      else if (cur.length) { segs.push(cur); cur = []; }
    }
    if (cur.length) segs.push(cur);
    return segs.filter((s) => s.length >= 2).map(smoothSeg).join(' ');
  };

  const series = view === 'mood'
    ? [
      { key: 'mood', label: 'Pre mood', color: '#4f6bed', dashed: false },
      { key: 'moodAfter', label: 'Mood after', color: '#f59e0b', dashed: true },
    ]
    : [
      { key: 'sleep', label: 'Sleep', color: '#38bdf8', dashed: false },
      { key: 'focus', label: 'Focus', color: '#a78bfa', dashed: false },
      { key: 'execution', label: 'Execution', color: '#2bc48a', dashed: true },
    ];

  const hp = hover != null ? points[hover] : null;
  const tipRight = hover != null && xAt(hover) < pad.l + iw * 0.55;

  return (
    <div className="panel wpanel moodw">
      <div className="panel-head cchart-head">
        <div className="card-title truncate">Mood &amp; P&amp;L Timeline</div>
        <div className="row gap8 cchart-ctl">
          <Seg
            value={view}
            onChange={(v) => c.setOpt(item.id, 'view', v)}
            options={[
              { value: 'mood', label: 'Mood', title: 'Pre-session mood vs Mood after' },
              { value: 'prep', label: 'Sleep & Focus', title: 'Sleep, Focus, and Execution ratings' },
            ]}
          />
        </div>
      </div>

      {hasData && (
        <div className="moodw-stats">
          {view === 'mood' ? (
            <>
              {summary.avgMood != null && <span>Pre <b>{emojiFor(summary.avgMood)} {summary.avgMood.toFixed(1)}</b></span>}
              {summary.avgMoodAfter != null && <span>After <b>{emojiFor(summary.avgMoodAfter)} {summary.avgMoodAfter.toFixed(1)}</b></span>}
              {summary.avgShift != null && (
                <span>
                  Shift <b className={summary.avgShift > 0.05 ? 'pos' : summary.avgShift < -0.05 ? 'neg' : ''}>
                    {summary.avgShift >= 0 ? '+' : ''}{summary.avgShift.toFixed(1)}
                  </b>
                </span>
              )}
              {summary.dropDays > 0 && <span className="muted">{summary.dropDays} mood drop{summary.dropDays === 1 ? '' : 's'}</span>}
            </>
          ) : (
            <>
              {summary.avgSleep != null && <span>Sleep <b>{summary.avgSleep.toFixed(1)}★</b></span>}
              {summary.avgFocus != null && <span>Focus <b>{summary.avgFocus.toFixed(1)}★</b></span>}
              {summary.avgExecution != null && <span>Execution <b>{summary.avgExecution.toFixed(1)}★</b></span>}
            </>
          )}
        </div>
      )}

      <div className="wbody">
        <div ref={ref} className="cchart-box" onMouseLeave={() => setHover(null)}>
          {!hasData ? (
            <div className="w-empty col gap8">
              <div>No {view === 'mood' ? 'mood' : 'sleep, focus, or execution'} ratings logged yet.</div>
              <a className="btn xs" href="#/diary">Open Daily Diary</a>
            </div>
          ) : w > 0 && (
            <svg
              width={W}
              height={H}
              className="cchart-svg"
              style={{ cursor: 'pointer' }}
              onMouseMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const i = Math.floor((e.clientX - r.left - pad.l) / band);
                setHover(i >= 0 && i < points.length ? i : null);
              }}
              onClick={() => { if (hp && openDay) openDay(hp.date); }}
            >
              {[1, 2, 3, 4, 5].map((r) => (
                <g key={r}>
                  <line x1={pad.l} x2={W - pad.r} y1={yRating(r)} y2={yRating(r)} className={r === 3 ? 'cchart-zero' : 'cchart-grid'} />
                  <text x={pad.l - 7} y={yRating(r)} className="cchart-tick" textAnchor="end" dominantBaseline="middle" style={{ fontSize: view === 'mood' ? 12 : 10.5 }}>
                    {view === 'mood' ? MOOD_EMOJIS[r - 1] : `${r}★`}
                  </text>
                </g>
              ))}

              {hasPnl && [maxPnl, 0, -maxPnl].map((v, idx) => (
                <text key={idx} x={W - pad.r + 6} y={yPnl(v)} className="cchart-tick" dominantBaseline="middle">
                  {state.settings.privacy ? '••' : axisMoney(v)}
                </text>
              ))}

              {/* Daily P&L background bars */}
              {hasPnl && points.map((p, i) => {
                if (p.net == null || p.net === 0) return null;
                const y1 = yPnl(p.net);
                return (
                  <rect
                    key={`pnl-${p.date}`}
                    x={xAt(i) - barW / 2}
                    width={barW}
                    y={Math.min(yZero, y1)}
                    height={Math.max(1.5, Math.abs(y1 - yZero))}
                    fill={p.net >= 0 ? 'var(--pos)' : 'var(--neg)'}
                    opacity={hover === i ? 0.7 : 0.22}
                    rx="1.5"
                  />
                );
              })}

              {/* Rating trend lines + points */}
              {series.map((s) => {
                const d = linePath(s.key);
                return (
                  <g key={s.key}>
                    {d && (
                      <path
                        d={d}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={s.dashed ? 1.8 : 2.1}
                        strokeDasharray={s.dashed ? '4 3' : undefined}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )}
                    {points.map((p, i) => (p[s.key] != null ? (
                      <g key={`${s.key}-${p.date}`}>
                        {hover === i && <circle cx={xAt(i)} cy={yRating(p[s.key])} r={7.5} fill={s.color} opacity={0.22} />}
                        <circle
                          cx={xAt(i)}
                          cy={yRating(p[s.key])}
                          r={hover === i ? 4.8 : points.length > 35 ? 2.2 : 3}
                          fill={s.color}
                          stroke="var(--panel)"
                          strokeWidth={hover === i ? 1.6 : 1.2}
                        />
                      </g>
                    ) : null))}
                  </g>
                );
              })}

              {/* X-axis dates */}
              {points.map((p, i) => (i % every === 0 || i === points.length - 1 ? (
                <text key={`x-${p.date}`} x={xAt(i)} y={H - 6} className="cchart-tick" textAnchor="middle">
                  {fmtShortDate(p.date)}
                </text>
              ) : null))}
            </svg>
          )}

          {hp && (
            <div className="cchart-tip" style={tipRight ? { right: pad.r + 8 } : { left: pad.l + 8 }}>
              <div style={{ fontWeight: 600 }}>{fmtDate(hp.date)}</div>
              {hp.mood != null && (
                <div className="row between gap12">
                  <span className="row gap6"><i style={{ background: '#4f6bed' }} />Pre mood</span>
                  <b>{MOOD_EMOJIS[hp.mood - 1]} {MOOD_NAMES[hp.mood - 1]}</b>
                </div>
              )}
              {hp.moodAfter != null && (
                <div className="row between gap12">
                  <span className="row gap6"><i style={{ background: '#f59e0b' }} />Mood after</span>
                  <b>
                    {MOOD_EMOJIS[hp.moodAfter - 1]} {MOOD_NAMES[hp.moodAfter - 1]}
                    {hp.shift != null && hp.shift !== 0 && (
                      <span className={hp.shift > 0 ? 'pos' : 'neg'} style={{ marginLeft: 5 }}>
                        {hp.shift > 0 ? `↑${hp.shift}` : `↓${Math.abs(hp.shift)}`}
                      </span>
                    )}
                  </b>
                </div>
              )}
              {(hp.sleep || hp.focus || hp.execution) && (
                <div className="muted" style={{ fontSize: 11.5 }}>
                  {[hp.sleep && `Sleep ${hp.sleep}★`, hp.focus && `Focus ${hp.focus}★`, hp.execution && `Exec ${hp.execution}★`].filter(Boolean).join(' · ')}
                </div>
              )}
              {hp.net != null && (
                <div className="row between gap12">
                  <span className="muted">{hp.trades} trade{hp.trades === 1 ? '' : 's'}{hp.blockers ? ` · ${hp.blockers}!` : ''}</span>
                  <b className={hp.net >= 0 ? 'pos' : 'neg'}><Private>{fmtMoney(hp.net, { sign: true })}</Private></b>
                </div>
              )}
              <div className="muted2" style={{ fontSize: 11 }}>Click to open diary</div>
            </div>
          )}
        </div>

        {hasData && (
          <div className="cchart-legend">
            {series.map((s) => <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>)}
            {hasPnl && <span><i style={{ background: 'linear-gradient(90deg, var(--pos) 50%, var(--neg) 50%)', opacity: 0.6 }} />Daily P&amp;L</span>}
          </div>
        )}
      </div>
    </div>
  );
}
