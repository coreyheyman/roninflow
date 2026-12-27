import React, { useEffect, useRef, useState } from 'react';
import { replayAll, replayTrade } from '../lib/tickReplay';
import { engineTicks, savedTicks, tickLoader } from '../lib/tickSource';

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
    {expanded && <Batch key={symbol} trades={trades} symbol={symbol} desktop={desktop}/>}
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

const cash=n=>(n<0?'−$':'$')+Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
const count=(n,one,many=one+'s')=>n.toLocaleString()+' '+(n===1?one:many);
/** The whole backtest through recorded trades, beside what the bars gave. */
function Batch({trades,symbol,desktop}) {
  const [config,setConfig]=useState({latency:0,spread:1,ahead:0,participation:100});
  const [run,setRun]=useState(null);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[]);
  // Another backtest makes the numbers below stale.
  useEffect(()=>{active.current?.abort();active.current=null;setRun(null);},[trades.length,trades[0]?.e,trades.at(-1)?.e,trades.reduce((n,t)=>n+t.pnl,0)]); // eslint-disable-line react-hooks/exhaustive-deps
  const button=desktop?'rfx-lab-add':'btn sm';
  const start=async()=>{
    const settings=Object.fromEntries(Object.entries(config).map(([k,v])=>[k,v===''?NaN:Number(v)]));
    if (!Object.values(settings).every(n=>Number.isSafeInteger(n)&&n>=0) || settings.participation<1 || settings.participation>100) { setRun({error:'Use nonnegative whole numbers and 1–100% participation.'}); return; }
    const controller=new AbortController();
    active.current?.abort(); active.current=controller;
    setRun({busy:true,done:0});
    const list=[...trades].sort((a,b)=>a.e-b.e);
    const result=await replayAll(list,settings,tickLoader(symbol,desktop,controller.signal),{signal:controller.signal,onProgress:done=>{if(active.current===controller)setRun({busy:true,done});}});
    if (active.current===controller) { active.current=null; setRun({result}); }
  };
  const r=run?.result, missing=r?Object.entries(r.missing).sort((a,b)=>b[1]-a[1]):[];
  return <div style={{padding:12,border:'1px solid color-mix(in srgb, currentColor 25%, transparent)',borderRadius:7,marginTop:8}}>
    <b>Check all {count(trades.length,'trade')} tick by tick</b>
    <div style={{...line,marginBlock:8}}>{fields.map(([key,label])=><label key={key} style={{display:'grid',gap:3}}>{label}
      <input style={{...input,width:90}} type="number" disabled={run?.busy} min={key==='participation'?1:0} max={key==='participation'?100:undefined} value={config[key]} onChange={e=>{setRun(null);setConfig({...config,[key]:e.target.value});}}/>
    </label>)}</div>
    {run?.busy ? <div style={line}><span role="status">Checked {run.done} of {trades.length}. {desktop && 'Past hours come from Rithmic one at a time, so the first run can take a while.'}</span>
      <button type="button" className={button} onClick={()=>active.current?.abort()}>Stop</button></div>
      : <button type="button" className={button} onClick={()=>void start()}>{r?'Check again':'Check every trade'}</button>}
    {run?.error && <p role="alert">{run.error}</p>}
    {r && <div aria-live="polite" style={{marginTop:8}}>
      {r.checked>0 ? <>
        <b>{r.checked} of {count(r.total,'trade')} checked{r.stopped?' before you stopped':''}. Tick by tick {cash(r.ticks)}, backtest {cash(r.backtest)} on the same trades: {r.ticks>=r.backtest?'+':''}{cash(r.ticks-r.backtest)}.</b>
        <div>{r.same} the same, {r.better} better, {r.worse} worse. {count(r.flipped,'trade')} went from a win to a loss or back.{r.unfilled>0 && ' '+count(r.unfilled,'entry','entries')+' never filled and count as $0.'}</div>
        {r.dual>0 && <div>{count(r.dual,'trade')} had a bar where the order of prices was unknown. The backtest gave {cash(r.dualBacktest)} for them, the ticks {cash(r.dualTicks)}.</div>}
        <div style={{opacity:.8}}>From {r.sources.join(' + ')}. Backtest totals stay as they are.</div>
      </> : <b>{r.stopped?'Stopped before any trade was checked.':'No trade could be checked, so there is no tick result.'}</b>}
      {r.partial>0 && <div>{count(r.partial,'trade')} left out: the exit did not complete at this size.</div>}
      {missing.map(([why,n])=><div key={why}>{count(n,'trade')} not checked: {why}.</div>)}
      {r.rows.some(x=>x.net!=null) && <details style={{marginTop:6}}><summary style={{cursor:'pointer'}}>Largest differences</summary>
        <div style={{fontVariantNumeric:'tabular-nums'}}>{r.rows.filter(x=>x.net!=null && Math.abs(x.net-x.pnl)>=0.011).sort((a,b)=>Math.abs(b.net-b.pnl)-Math.abs(a.net-a.pnl)).slice(0,25).map((x,i)=>
          <div key={i}>{new Date(x.e*1000).toLocaleString()} · {x.d>0?'Buy':'Sell'} · backtest {cash(x.pnl)} · ticks {cash(x.net)}{x.why && ' · '+x.why}</div>)}</div></details>}
    </div>}
  </div>;
}
