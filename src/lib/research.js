// Closed-trade results only. Never filter on whether a session made money.
const round = n => Math.round(n * 100) / 100;
import { isWin, isLoss } from './stats.js';
export const sessionDate = day => new Date(day * 86400000).toISOString().slice(0,10);
const first = s => s.spans[0];
const end = s => s.spans.at(-1);

function regime(s) {
  const change=s.close-s.open;
  return !change || Math.abs(change)<(s.high-s.low)/2 ? 'Balanced' : change>0 ? 'Up' : 'Down';
}

export function snapshot(name,symbol,period,sessions,trades,settings) {
  // Retain trade fields, without the much larger per-trade replay bars.
  return {name,symbol,period,sessions,settings,trades:trades.map(({e,x,d,q,ep,xp,pnl,fee,r,day})=>
    ({e,x,d,q,ep,xp,pnl,fee,r,day}))};
}

function align(runs) {
  const maps=runs.map(run=>new Map(run.sessions.map(s=>[s.day,s])));
  const dates=[...new Set(maps.flatMap(m=>[...m.keys()]))].sort((a,b)=>a-b);
  const excluded=new Map(), rows=[];
  for(const day of dates){
    const [a,b]=maps.map(m=>m.get(day));
    const row=a||b;
    rows.push(row);
    if(!a || (runs.length>1 && !b)) excluded.set(day,!a?'Absent from current run':'Absent from pinned run');
    else if(a.skip || b?.skip) excluded.set(day,a.skip || b.skip);
    else if(b && a.spans.join()!==b.spans.join()) excluded.set(day,'Different minute coverage');
    else if(b && a.checksum!==b.checksum) excluded.set(day,'Different price, volume or order-flow inputs');
  }
  // If either variant holds through an excluded day, exclude the whole connected
  // stretch from both. Dropping just the affected trade would bias the comparison.
  const linked=new Set();
  for(const run of runs){
    let i=0;
    for(const t of run.trades){
      if(!Number.isFinite(t.pnl) || !Number.isFinite(t.e) || !Number.isFinite(t.x) || t.x<t.e)
        throw Error('Invalid trade in the report.');
      while(i<rows.length && end(rows[i])<=t.e)i++;
      if(i>=rows.length || first(rows[i])>t.e) throw Error('Trade outside recorded sessions.');
      let k=i;
      while(k+1<rows.length && first(rows[k+1])<=t.x) linked.add(++k);
      if(t.x>=end(rows[k]) || t.day!==rows[k].day) throw Error('Unmatched exit session.');
    }
  }
  for(let start=0;start<rows.length;){
    let limit=start+1;
    while(linked.has(limit))limit++;
    const group=rows.slice(start,limit);
    if(group.some(s=>excluded.has(s.day))) for(const s of group)
      if(!excluded.has(s.day)) excluded.set(s.day,'Position spans an excluded session');
    start=limit;
  }
  return {rows,excluded};
}

function metrics(run,rows,excluded,extra) {
  const byDay=new Map(), regimes={};
  let segment=0;
  for(const s of rows){
    if(excluded.has(s.day)){segment++;continue;}
    const kind=regime(s);
    const group=regimes[kind]??={sessions:0,trades:0,net:0};
    group.sessions++;
    byDay.set(s.day,{day:s.day,minutes:s.minutes,kind,segment,net:0,count:0});
  }
  let seconds=0,minutes=0,net=0,peak=0,dd=0,fees=0,qty=0,wins=0,losses=0,secondsHeld=0;
  const taken=run.trades.filter(t=>byDay.has(t.day));
  const spans=[];
  for(const s of rows) if(byDay.has(s.day)){
    minutes+=s.minutes;
    for(let j=0;j<s.spans.length;j+=2) spans.push([s.spans[j],s.spans[j+1]]);
  }
  let cursor=0;
  for(const t of taken){
    const row=byDay.get(t.day);
    row.count++; row.net=round(row.net+t.pnl);
    const group=regimes[row.kind];
    group.trades++; group.net=round(group.net+t.pnl);
    net=round(net+t.pnl); peak=Math.max(peak,net); dd=Math.max(dd,peak-net);
    qty+=t.q; fees+=t.fee||0; wins+=Number(isWin(t)); losses+=Number(isLoss(t));
    secondsHeld+=t.x-t.e;
    while(cursor<spans.length && spans[cursor][1]<=t.e) cursor++;
    for(let j=cursor;j<spans.length && spans[j][0]<t.x;j++)
      seconds+=Math.max(0,Math.min(t.x,spans[j][1])-Math.max(t.e,spans[j][0]));
  }
  const days=[...byDay.values()];
  const ranked=[...taken].sort((a,b)=>b.pnl-a.pnl);
  const best=ranked.filter(t=>t.pnl>0).slice(0,3);
  const worst=ranked.filter(t=>t.pnl<0).slice(-3).reverse();
  return {days,regimes,minutes,trades:taken.length,net,dd:round(dd),fees:round(fees),qty,
    exposure:minutes ? seconds/(minutes*60) : 0, hours:secondsHeld/3600,
    winRate:wins+losses?wins/(wins+losses):null, adjusted:round(net-extra*qty),
    withoutBest:round(net-(best[0]?.pnl||0)),best,worst};
}

export function rolling(days,size) {
  const out=[];
  let net=0,trades=0;
  for(let i=0;i<days.length;i++){
    net+=days[i].net; trades+=days[i].count;
    if(i>=size){net-=days[i-size].net;trades-=days[i-size].count;}
    const start=days[i-size+1];
    if(start && start.segment===days[i].segment)
      out.push({from:start.day,to:days[i].day,net:round(net),trades});
  }
  return out;
}

export function compareRuns(current,pinned,extra=0) {
  if(!Number.isFinite(extra)||extra<0) throw Error('Enter a nonnegative additional cost.');
  if(pinned && (current.symbol!==pinned.symbol || current.period!==pinned.period))
    throw Error('Choose the same instrument and test period type.');
  const runs=pinned?[current,pinned]:[current];
  const {rows,excluded}=align(runs);
  return {reports:runs.map(r=>metrics(r,rows,excluded,extra)),
    exclusions:rows.filter(s=>excluded.has(s.day)).map(s=>({date:sessionDate(s.day),reason:excluded.get(s.day)}))};
}
