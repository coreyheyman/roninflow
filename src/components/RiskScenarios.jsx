import { useEffect, useRef, useState } from 'react';
import { DEFAULT_RISK, tierDD } from '../lib/playbook';

const usd = new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:2});
const pct=v=>(v*100).toFixed(1)+'%';
const row={display:'flex',alignItems:'center',flexWrap:'wrap',gap:10};
const grid={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(150px,100%),1fr))',gap:10,marginBlock:10};
const control={width:'100%',minWidth:0,borderRadius:5,padding:5,boxSizing:'border-box',border:'1px solid color-mix(in srgb,currentColor 35%,transparent)',background:'var(--panel, Canvas)',color:'inherit'};
const prefs='rfx.scenario.v1';
const fields=[['capital','Starting equity ($)'],['drawdown','Max loss ($)'],['daily','Daily cap ($) · 0 off'],['copies','Identical accounts'],['payout','Payout ($) · 0 off'],['every','Every N sessions'],['paths','Paths'],['seed','Seed']];
function defaults(initial){
  const base={sample:'day',floor:'eod',capital:Number(initial)||50000,drawdown:2000,daily:0,copies:1,payout:0,every:10,paths:2000,seed:7,hard:false,tiers:false};
  try {return {...base,...JSON.parse(localStorage.getItem(prefs)||'{}')};} catch {return base;}
}
function exportRun(input,result){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,...input,result})],{type:'application/json'}));
  a.href=url; a.download='risk-scenario.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function RiskScenarios({trades:training,held,plan=DEFAULT_RISK,initial,desktop=false}){
  const [useHeld,setUseHeld]=useState(false);
  const testing=useHeld && !!held?.length;
  const trades=testing?held:training;
  const [expanded,setExpanded]=useState(false);
  const [values,setValues]=useState(()=>defaults(initial));
  const [out,setOut]=useState({});
  const worker=useRef(null);
  const button=desktop?'rfx-btn-secondary':'btn sm';
  // Only arithmetic inputs are needed. Do not export account identifiers or journal notes.
  const thresholds=tierDD(plan);
  const policy=JSON.stringify(values.tiers ? {
    tiers:plan.tiers.map((t,i)=>({id:t.id,dailyLL:t.dailyLL,capDD:thresholds[i]})),
    maxLossStreak:plan.maxLossStreak,greenMultiple:plan.greenMultiple,normalTier:plan.normalTier,
    unlockTop:plan.unlockTop,ddMode:plan.ddMode,tierUpdate:plan.tierUpdate
  } : null);
  const cancel=()=>{worker.current?.terminate();worker.current=null;setOut({});};
  useEffect(()=>{
    setOut({});
    return ()=>{worker.current?.terminate();worker.current=null;};
  },[trades,policy]);
  const change=(key,value)=>{cancel();setValues(prev=>({...prev,[key]:value}));};
  const run=()=>{
    cancel();
    const config={...values};
    for(const [key] of fields) config[key]=values[key]===''?NaN:Number(values[key]);
    const input={samplePeriod:testing?'held-back':'training',config,plan:JSON.parse(policy),trades:trades.map(({day,pnl})=>({day,pnl}))};
    try {
      const w=new Worker(new URL('../lib/riskWorker.js',import.meta.url),{type:'module'});
      worker.current=w;
      setOut({busy:true});
      const finish=data=>{
        if(worker.current!==w) return;
        w.terminate();worker.current=null;
        let saved=true;
        if(data.result) try {localStorage.setItem(prefs,JSON.stringify(config));}catch{saved=false;}
        setOut({...data,input,saved});
      };
      w.onmessage=e=>finish(e.data);
      w.onerror=()=>finish({error:'Scenario worker failed to load. No results produced.'});
      w.postMessage(input);
    }catch(e){cancel();setOut({error:e.message});}
  };
  const r=out.result;
  if(!trades.length)return null;
  return <div style={{fontSize:12,lineHeight:1.55,marginBlock:12}}>
    <button type="button" className={button} aria-expanded={expanded} onClick={()=>{if(expanded)cancel();setExpanded(!expanded);}}>{expanded?'Hide':'Open'} Monte Carlo risk scenarios</button>
    {expanded && <div style={{padding:12,border:'1px solid color-mix(in srgb,currentColor 25%,transparent)',borderRadius:8,marginTop:8}}>
      <div style={row}><b>{testing?'Held-back':'In-sample'} stress test · hypothetical limits</b>
        {held?.length>0 && <label><input type="checkbox" checked={testing} onChange={e=>{cancel();setUseHeld(e.target.checked);}}/> Use revealed final test trades</label>}
      </div>
      <div>Uses net results at trade close, grouped by exit session. Sessions without trades and unrealized swings are excluded. Whole blocks retain the original order of losses within each block.</div>
      <div style={grid}>
        <label>Resample<select style={control} value={values.sample} onChange={e=>change('sample',e.target.value)}>
          <option value="trade">Individual trades</option><option value="day">Whole sessions</option><option value="week">Monday–Sunday weeks</option>
        </select></label>
        <label>Loss floor<select style={control} value={values.floor} onChange={e=>change('floor',e.target.value)}>
          <option value="fixed">Fixed from start</option><option value="close">Trail trade closes</option><option value="eod">Trail session closes</option>
        </select></label>
        {fields.map(([k,label])=><label key={k}>{label}<input style={control} type="number" min={0} step={['capital','daily','drawdown','payout'].includes(k)?0.01:1} value={values[k]} onChange={e=>change(k,e.target.value)}/></label>)}
      </div>
      <div style={row}>
        <label><input type="checkbox" checked={values.hard} onChange={e=>change('hard',e.target.checked)}/> Daily cap ends account</label>
        <label><input type="checkbox" checked={values.tiers} onChange={e=>change('tiers',e.target.checked)}/> {desktop?'Example journal tiers':'Selected journal plan tiers'}</label>
      </div>
      {values.tiers && <div>Daily limits · {plan.tiers.map((t,i)=>t.name+' '+usd.format(t.dailyLL)+(thresholds[i]?' at '+usd.format(thresholds[i])+' drawdown':'')).join(' · ')}. Starts fresh. The tighter active limit wins. Trade size stays fixed to history.</div>}
      <p>Daily hits otherwise pause the session. Payouts use surplus above starting equity and leave the floor unchanged. Each path ends on breach or after the original number of active sessions.</p>
      <div style={row}>
        <button type="button" className={button} onClick={out.busy?cancel:run}>{out.busy?'Cancel simulation':'Run simulation'}</button>
        {r && <button type="button" className={button} onClick={()=>exportRun(out.input,r)}>Export inputs and results</button>}
      </div>
      {out.error && <p role="alert">{out.error}</p>}
      {r && <div aria-live="polite">
        <p>{r.paths.toLocaleString()} paths · Seed {r.seed} · {r.units} source blocks · {r.days} sessions · {r.trades} trades</p>
        {r.units<10 && <p>Few source blocks. Repeating a small sample can understate risk.</p>}
        {!out.saved && <p>Settings could not be saved locally. Export to keep this run.</p>}
        {[['Account breached',r.breach],['Floor hit',r.floor],['Daily limit hit',r.daily],['Received payout',r.withdrew],...(values.tiers?[['Tier changed',r.changed]]:[])].map(([label,event])=>
          <div key={label} style={{marginBottom:9}}>
            <div style={{...row,justifyContent:'space-between'}}><b>{label}</b><span>{event.hits} / {r.paths} · {pct(event.rate)} ({pct(event.low)}–{pct(event.high)})</span></div>
            <div style={{height:4,background:'color-mix(in srgb,currentColor 12%,transparent)'}}><div style={{background:'var(--accent,#8870ed)',width:pct(event.rate),height:'100%'}}/></div>
          </div>)}
        <div>Counts are paths with at least one hit and can overlap. The 95% intervals measure simulation noise only.</div>
        <div style={grid}>
          {Object.entries({'Ending equity · median':usd.format(r.balance.p50),'Trading net · 5th to 95th':usd.format(r.net.p5)+' to '+usd.format(r.net.p95),'Paid out · median':usd.format(r.payout.p50),'Trading drawdown · 95th':usd.format(r.dd.p95),'Losing streak · 95th':r.streak.p95+' trades','Profitable paths':pct(r.positive.rate)}).map(([label,v])=><div key={label}>{label}<br/><b>{v}</b></div>)}
        </div>
        {values.copies>1 && <p>Fully mirrored group of {values.copies} · 95th percentile drawdown {usd.format(r.groupDD.p95)} · Median net {usd.format(r.groupNet.p50)}. Identical fills and limits make every account breach together.</p>}
        <div>Per-account results include stopped paths. Trading drawdown excludes withdrawals. A profitable path can still breach a rule.</div>
      </div>}
    </div>}
  </div>;
}
