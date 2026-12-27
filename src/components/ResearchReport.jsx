import { useMemo, useState } from 'react';
import { compareRuns, rolling, sessionDate, snapshot } from '../lib/research';

// One reference for each period, kept in this browser only. Trade history never goes to preferences or sync.
const PINS='ronin.research.pins';
const pins=new Map();
try { for (const [k,v] of Object.entries(JSON.parse(localStorage.getItem(PINS) || '{}'))) if (Array.isArray(v?.trades) && Array.isArray(v?.sessions)) pins.set(k,v); } catch { /* start without references */ }
/** False when it is too big or storage is full: the reference then lasts until the window reloads. */
function savePins() {
  try {
    const text=JSON.stringify(Object.fromEntries(pins));
    if (text.length>1500000) { localStorage.removeItem(PINS); return false; }
    localStorage.setItem(PINS,text); return true;
  } catch { return false; }
}
const money=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const cash=n=>money.format(n);
const pct=n=>n==null?'—':(n*100).toFixed(1)+'%';
const row={display:'flex',flexWrap:'wrap',alignItems:'center',gap:8};
const border='1px solid color-mix(in srgb,currentColor 18%,transparent)';
const cell={padding:'6px 4px',textAlign:'right',borderBottom:border};
const field={width:86,padding:4,border,borderRadius:4,color:'inherit',background:'transparent'};
function download(data){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  a.href=url;a.download='strategy-comparison.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function ResearchReport({desktop=false,period,symbol,name,settings,trades,sessions,onTrade}){
  const [open,toggle]=useState(false);
  const button=desktop?'rfx-btn-secondary':'btn sm';
  if(!sessions?.length)return null;
  return <section style={{marginBlock:10,fontSize:12,lineHeight:1.5}}>
    <button className={button} type="button" aria-expanded={open} onClick={()=>toggle(!open)}>{open?'Hide':'Open'} research report · {period}</button>
    {open && <ReportBody key={JSON.stringify([symbol,period,name])} {...{period,symbol,name,settings,trades,sessions,onTrade,button,desktop}}/>}
  </section>;
}

function ReportBody({period,symbol,name,settings,trades,sessions,onTrade,button,desktop}){
  const [pinned,pin]=useState(()=>pins.get(period)?.symbol===symbol?pins.get(period):null);
  const [label,rename]=useState(name);
  const [kept,setKept]=useState(true);
  const [cost,setCost]=useState('1');
  const [windowSize,setWindow]=useState(5);
  const [selection,select]=useState(null);
  const focus=selection?.source===trades ? selection : null;
  const current=useMemo(()=>snapshot(label||name,symbol,period,sessions,trades,settings),[label,name,symbol,period,sessions,trades,settings]);
  const result=useMemo(()=>{
    try{return compareRuns(current,pinned,cost===''?NaN:Number(cost));}
    catch(e){return {error:e.message};}
  },[current,pinned,cost]);
  const {reports,exclusions}=result;
  const series=reports?.map(r=>rolling(r.days,windowSize));
  const points=series?.[0]||[];
  const recent=points.slice(-60);
  const scale=series?.reduce((max,a)=>a.slice(-60).reduce((m,v)=>Math.max(m,Math.abs(v.net)),max),1);
  const span=reports?.[0].days;
  const columns=[['Net',r=>cash(r.net)],['Trades',r=>r.trades],['Win rate',r=>pct(r.winRate)],
    ['Drawdown at close',r=>cash(r.dd)],['Hours held',r=>r.hours.toFixed(2)],['Exposure',r=>pct(r.exposure)],
    ['Fees',r=>cash(r.fees)],['After extra costs',r=>cash(r.adjusted)],['Without top winner',r=>cash(r.withoutBest)]];
  const runs=pinned?[current,pinned]:[current];
  const choose=(t,i)=>{select({t,i,source:trades});if(i===0)onTrade?.(t);};
  return <div style={{padding:12,border,borderRadius:7,marginTop:8}}>
    <div style={row}><b>{symbol} · {period}</b>
      <input style={{...field,width:142}} aria-label="Variant name" value={label} onChange={e=>rename(e.target.value)}/>
      <button type="button" className={button} onClick={()=>{pins.set(period,current);setKept(savePins());pin(current);select(null);}}>{pinned?'Replace reference':'Pin as reference'}</button>
      {pinned && <button className={button} type="button" onClick={()=>{pins.delete(period);savePins();pin(null);select(null);}}>Clear reference</button>}
    </div>
    <p>{pinned?'Only sessions with matching minutes, prices, volume and available order flow are compared.':'Pin this run, then test another variant on the same symbol in this window. The reference stays on this computer until you clear it.'}{pinned && !kept && ' This reference is too large to keep, so it clears on reload.'}</p>
    <label>Extra round-trip cost per unit ($) <input style={field} type="number" min={0} step={0.01} value={cost} onChange={e=>setCost(e.target.value)}/></label>
    {result.error && <p role="alert">{result.error}</p>}
    {reports && <>
      <p><b>{span.length} matched sessions</b>{span.length>0 && ' · '+sessionDate(span[0].day)+' to '+sessionDate(span.at(-1).day)} · {exclusions.length} excluded</p>
      {exclusions.length>0 && <details><summary>Excluded sessions</summary><div style={{maxHeight:150,overflow:'auto'}}>{exclusions.map(x=><div key={x.date}>{x.date} · {x.reason}</div>)}</div></details>}
      {!span.length ? <p>No comparable dates. Check the selected period and source history.</p> : <>
        {pinned && <b>Net difference vs reference · {cash(reports[0].net-reports[1].net)}</b>}
        <div style={{overflow:'auto'}}><table style={{width:'100%',borderCollapse:'collapse'}}>
          <thead><tr><th style={{...cell,textAlign:'left'}}>Metric</th>{runs.map((r,i)=><th key={i} style={cell}>{i?'Pinned':'Current'} · {r.name}</th>)}</tr></thead>
          <tbody>{columns.map(([k,fn])=><tr key={k}><td style={{...cell,textAlign:'left'}}>{k}</td>{reports.map((r,i)=><td style={cell} key={i}>{fn(r)}</td>)}</tr>)}
          {['Up','Balanced','Down'].map(k=><tr key={k}><td style={{...cell,textAlign:'left'}}>{k} · sessions / trades / net</td>{reports.map((r,i)=>{
            const g=r.regimes[k];return <td key={i} style={cell}>{g?g.sessions+' / '+g.trades+' / '+cash(g.net):'—'}</td>;
          })}</tr>)}</tbody>
        </table></div>
        <p>Exposure uses held seconds within recorded minutes. Hours include overnight gaps. Costs keep fills fixed. Regimes describe exit sessions after the fact. Up or down requires an open-to-close move of at least half the session range.</p>
        <div style={row}><b>Rolling net</b>{[5,10,20].map(n=><button type="button" className={button} key={n} disabled={windowSize===n} onClick={()=>setWindow(n)}>{n} sessions</button>)}</div>
        {points.length ? <>
          <p>Positive windows · {series.map((a,i)=>(i?'Pinned ':'Current ')+a.filter(v=>v.net>0).length+'/'+a.length).join(' · ')}</p>
          <div style={{display:'flex',height:88,position:'relative',alignItems:'stretch'}}>
            <div style={{position:'absolute',top:'50%',width:'100%',borderTop:border}}/>
            {recent.map((p,j)=><div key={p.to} style={{display:'flex',flex:1}}>{series.map((a,i)=>{
              const v=a[points.length-recent.length+j];
              return <div key={i} title={runs[i].name+' · '+sessionDate(v.from)+' – '+sessionDate(v.to)+' · '+cash(v.net)+' · '+v.trades+' trades'} style={{flex:1,position:'relative'}}>
                <div style={{position:'absolute',left:0,width:'90%',background:i?'currentColor':'var(--accent,#8971ee)',opacity:i ? 0.6 : 1,height:Math.abs(v.net)/scale*49+'%',...(v.net<0?{top:'50%'}:{bottom:'50%'})}}/>
              </div>;
            })}</div>)}
          </div>
          <div>{sessionDate(recent[0].to)} – {sessionDate(recent.at(-1).to)} · Current in accent{pinned?', pinned in gray':''} · Last {recent.length} windows</div>
        </> : <p>Too few consecutive matched sessions. Windows never cross excluded dates.</p>}
        <h4>Largest contributors</h4>
        {reports.map((r,i)=><div key={i} style={{...row,marginBottom:6}}><b>{i?'Pinned':'Current'}</b>{[...r.best,...r.worst].map(t=>
          <button key={t.e} className={button} type="button" onClick={()=>choose(t,i)}>{sessionDate(t.day)} · {cash(t.pnl)}</button>)}</div>)}
        {focus && desktop && <button type="button" className={button} onClick={()=>{onTrade(null);select(null);}}>Restore chart trades</button>}
        {focus && <p>{runs[focus.i]?.name} · {focus.t.d>0?'Long':'Short'} {focus.t.q} · {new Date(focus.t.e*1000).toLocaleString()} @ {focus.t.ep} → {new Date(focus.t.x*1000).toLocaleString()} @ {focus.t.xp} · {focus.t.r} · {cash(focus.t.pnl)}</p>}
      </>}
      <button className={button} type="button" onClick={()=>download({runs,reports,exclusions,extraCost:Number(cost),windowSize,series})}>Export comparison JSON</button>
    </>}
  </div>;
}
