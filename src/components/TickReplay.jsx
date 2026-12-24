import React, { useEffect, useState } from 'react';
import { replayTrade } from '../lib/tickReplay';

const fields = [['latency','Entry latency (ms)'],['spread','Spread (ticks)'],['ahead','Queue ahead (lots)'],['participation','Print participation (%)']];
const pretty = n => n == null ? '—' : +n.toFixed(8);
const clock = ms => new Date(ms).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3});
const line = {display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'};
const input = {background:'transparent',color:'inherit',border:'1px solid currentColor',borderRadius:4,padding:'4px 6px',minWidth:0,maxWidth:'100%'};

export default function TickReplay({trades,symbol,desktop=false}) {
  const [expanded,setExpanded]=useState(false);
  const [index,setIndex]=useState(0);
  if (!trades.length) return null;
  const list=expanded ? trades.slice(-300).reverse() : [];
  const selected=list[index] || list[0];
  return <div style={{marginBlock:10,fontSize:12,lineHeight:1.55}}>
    <button type="button" className={desktop?'rfx-lab-add':'btn sm'} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Hide':'Inspect'} tick replay · {symbol}</button>
    {selected && <div style={{padding:12,border:'1px solid color-mix(in srgb, currentColor 25%, transparent)',borderRadius:7,marginTop:8}}>
      <div style={line}><b>Entry to exit</b>
        <select aria-label="Backtest trade" className={desktop?'':'select'} style={{...input,background:desktop?'var(--panel, Canvas)':'var(--bg, Canvas)'}} value={list[index]?index:0} onChange={e=>setIndex(Number(e.target.value))}>
          {list.map((t,i)=><option value={i} key={i}>{new Date(t.e*1000).toLocaleString()} · {t.d>0?'Buy':'Sell'} {t.q} @ {t.ep}</option>)}
        </select>
      </div>
      <Scenario symbol={symbol} trade={selected} desktop={desktop} key={symbol+':'+selected.e+':'+selected.d}/>
      <div style={{opacity:.8}}>Latest 300 trades of up to six hours. Trailing stops follow every trade here, while the backtest moves them once a bar, so exits can differ. Rule, time and end-of-day exits happen when the backtest took them. Backtest totals stay as they are.</div>
    </div>}
  </div>;
}

const SOURCES={rithmic:'Rithmic',recorded:'Recorded on this PC',live:'Live today'};
/** Whole hours from the engine: memory, recordings, or Rithmic's history, which can take a while. */
async function engineTicks(symbol,from,to,signal,progress) {
  const ticks=[], from0=from-from%3600, sources=new Set();
  for (let h=from0;h<to;h+=3600) {
    progress(Math.round(100*(h-from0)/(to-from0)));
    for (const until=Date.now()+180000;;) {
      const response=await fetch('http://127.0.0.1:17420/api/journal-feed/tick-hour?root='+encodeURIComponent(symbol)+'&contract=&from='+h+'&to='+(h+3600),{signal});
      const data=await response.json().catch(()=>({}));
      if (!response.ok || !data.ok) throw Error(data.error || 'Recorded trades are unavailable.');
      if (data.pending && Date.now()<until) { await new Promise(done=>setTimeout(done,1000)); if (signal.aborted) throw Error('Stopped'); continue; }
      if (!data.complete) throw Error((data.why || 'Every trade of this hour is not available')+'. No bar estimates substituted.');
      sources.add(SOURCES[data.source] || data.source);
      for (const t of data.ticks) if (t[0]>=from*1000 && t[0]<to*1000) ticks.push(t);
      break;
    }
  }
  return {ticks,source:[...sources].join(' + ')};
}
/** The journal's saved ticks, three hours at a time. */
async function savedTicks(symbol,from,to,signal) {
  const ticks=[], sources=new Set();
  for (let a=from;a<to;a+=10800) {
    const response=await fetch('/api/candles/ticks?savedOnly=1&symbol='+encodeURIComponent(symbol)+'&from='+a+'&to='+Math.min(to,a+10800),{signal});
    if (!response.ok) throw Error('Recorded trades are unavailable.');
    const data=await response.json();
    if (!data.exact || data.hours?.none?.length || data.sources?.length!==1) throw Error('One matching source with saved trades is required. No bar estimates substituted.');
    sources.add(data.sources[0]);
    for (const t of data.ticks) ticks.push(t);
  }
  if (sources.size!==1) throw Error('One matching source with saved trades is required. No bar estimates substituted.');
  return {ticks,source:[...sources][0]};
}

function Scenario({trade,symbol,desktop}) {
  const [config,setConfig]=useState({latency:0,spread:1,ahead:0,participation:100});
  const [state,setState]=useState({});
  const [request,setRequest]=useState(null);
  const r=trade.replay;
  useEffect(()=>{
    if (!request || request.trade!==trade) return;
    const controller=new AbortController();
    const load=async()=>{
      const from=r.bars[0][0],to=r.bars.at(-1)[0]+60;
      const data=desktop ? await engineTicks(symbol,from,to,controller.signal,done=>setState({loading:true,trade,done})) : await savedTicks(symbol,from,to,controller.signal);
      const result=replayTrade(trade,data.ticks,request.config);
      if (!controller.signal.aborted) setState({result,count:data.ticks.length,source:data.source,trade});
    };
    load().catch(e=>{if (!controller.signal.aborted) setState({error:e.message,trade});});
    return ()=>controller.abort();
  },[request,trade,desktop,symbol,r]);
  if (!r?.bars?.length) return <p>Choose a recent trade lasting up to six hours or rerun the backtest.</p>;
  const out=state.trade===trade?state:{};
  const result=out.result;
  return <>
    <div style={{marginBlock:8}}>{r.type} {r.price??''} · Stop {pretty(r.stop)} · Target {pretty(r.target)}{r.trail>0 && <> · Trails by {pretty(r.trail)}</>}{r.be && <> · Break-even after {pretty(r.be.at)}</>}{r.forced && <> · {r.forced.why} exit at {new Date(r.forced.at*1000).toLocaleTimeString()}</>} · Slippage {pretty(r.slip/r.tick)} ticks</div>
    <div style={line}>{fields.map(([key,label])=><label key={key} style={{display:'grid',gap:3}}>{label}
      <input style={{...input,width:90}} type="number" min={key==='participation'?1:0} max={key==='participation'?100:undefined} value={config[key]}
        onChange={e=>{setRequest(null);setState({});setConfig({...config,[key]:e.target.value});}}/>
    </label>)}</div>
    <p>Modeled spread and queue, without historical quotes or order priority. Passive touches need opposite-side volume. Size capped per print, rounded down to whole lots.</p>
    <button type="button" className={desktop?'rfx-lab-add':'btn sm'} disabled={out.loading} onClick={()=>{
      setState({loading:true,trade});
      setRequest({trade,config:Object.fromEntries(Object.entries(config).map(([k,v])=>[k,v===''?NaN:Number(v)]))});
    }}>{out.loading?'Loading…'+(out.done>0?' '+out.done+'%':''):desktop?'Replay the ticks':'Replay saved ticks'}</button>
    {out.error && <p role="alert">{out.error}</p>}
    {result && <div aria-live="polite" style={{marginBlock:8}}>
      <b>{out.source} · {out.count.toLocaleString()} prints · Filled {result.entered}/{trade.q} · Average {pretty(result.avg)} · Open {result.open} · Closed net {result.net==null?'—':'$'+result.net.toFixed(2)}</b>
      <div>Backtest: {trade.xp==null?'—':pretty(trade.xp)} by {({stop:'stop',trail:'trailing stop',target:'target',time:'time',bars:'bar limit',signal:'exit rule',reverse:'reversal',eod:'end of day',end:'end of data'})[trade.r] ?? trade.r}, net ${trade.pnl?.toFixed(2)}{result.net!=null && !result.open && result.entered===trade.q && <> · Tick by tick {result.net>=trade.pnl?'+':'−'}${Math.abs(result.net-trade.pnl).toFixed(2)}</>}{result.moves>0 && <> · Stop moved {result.moves} time{result.moves===1?'':'s'}, last at {pretty(result.stop)}</>}</div>
      <div style={{maxHeight:160,overflow:'auto',fontVariantNumeric:'tabular-nums'}}>
        {result.fills.slice(0,200).map((f,i)=><div key={i}>{clock(f.ms)} · {f.kind} · {f.n} @ {pretty(f.price)}</div>)}
        {result.fills.length>200 && <div>First 200 of {result.fills.length} fills shown.</div>}
      </div>
    </div>}
  </>;
}
