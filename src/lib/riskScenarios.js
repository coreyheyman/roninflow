import { advanceTier, ddSteps, normalIndex } from './playbook.js';

const cents = v => Math.round(v * 100);
const check = (ok, msg) => { if (!ok) throw Error(msg); };
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Wilson interval describes simulation noise conditional on these inputs.
function frequency(hits, n) {
  const p = hits / n, z = 1.96, k = z*z/n;
  const half = z * Math.sqrt((p*(1-p)+k/4)/n);
  return {hits, rate:p, low:hits===0 ? 0 : Math.max(0,(p+k/2-half)/(1+k)), high:hits===n ? 1 : Math.min(1,(p+k/2+half)/(1+k))};
}
function summary(values, divisor=100) {
  values.sort((a,b)=>a-b);
  const q = p => values[Math.ceil(p*values.length)-1]/divisor;
  return {p5:q(.05),p50:q(.5),p95:q(.95),p99:q(.99)};
}

export function simulateRisk(trades, cfg, plan) {
  const {seed, paths, sample, floor, capital, drawdown, daily, hard, copies, payout, every} = cfg;
  check(['trade','day','week'].includes(sample) && ['fixed','close','eod'].includes(floor),'Choose a sampling method and floor.');
  check(Number.isInteger(paths) && paths>=1 && paths<=20000 && Number.isInteger(seed) && seed>=0 && seed<=4294967295,
    'Enter 1–20,000 paths and an integer seed from 0 to 4294967295.');
  check([capital,drawdown,daily,payout].every(v=>Number.isFinite(v) && v>=0 && v<=1e10) &&
    cents(capital)>0 && cents(drawdown)>0 && drawdown<=capital && Number.isInteger(every) && every>=1 &&
    Number.isInteger(copies) && copies>=1 && copies<=1000,'Check capital, drawdown, daily limit, copies and payout schedule.');
  if (cfg.tiers) check(plan?.tiers?.length,'Select a risk plan before enabling tiers.');
  const risk = cfg.tiers ? plan : null;
  if (risk) check(risk.tiers?.length && risk.tiers.every(t=>Number.isFinite(+t.dailyLL) && cents(t.dailyLL)>0) &&
    risk.maxLossStreak>0 && risk.greenMultiple>=0,'Check the plan’s daily limits and tier rules.');
  const levels = risk ? ddSteps(risk) : [];
  const caps = risk?.tiers.map(t=>cents(t.dailyLL));
  const normal = risk ? (risk.unlockTop ? risk.tiers.length-1 : normalIndex(risk)) : 0;
  const days=[], weeks=[], pool=[];
  let last = -Infinity, week;
  for (const t of trades) {
    check(Number.isInteger(t.day) && t.day>=last && Number.isFinite(t.pnl) && Number.isSafeInteger(cents(t.pnl)),
      'Trades must have valid net P&L in trading-day order.');
    if (last !== t.day) {
      const w = Math.floor((t.day+3)/7); // epoch day zero was Thursday, weeks start Monday
      if (week!==w) { week=w; weeks.push([]); }
      days.push([]); weeks.at(-1).push(days.at(-1)); last=t.day;
    }
    const pnl=cents(t.pnl);
    days.at(-1).push(pnl); pool.push(pnl);
  }
  const blocks = sample==='week' ? weeks : days;
  const units = sample==='trade' ? pool.length : blocks.length;
  check(units>=2,'At least two sampling blocks are required. Extend the history or choose a shorter block.');
  check(paths*pool.length<=50000000,'Reduce paths or shorten the history to stay under 50 million expected trade draws.');
  const balances=[], nets=[], payouts=[], drawdowns=[], streaks=[], changes=[];
  let dailyHits=0, floorHits=0, breaches=0, profits=0, withdrawals=0, moved=0;
  const start=cents(capital), allowance=cents(drawdown), dll=cents(daily);
  for(let path=0;path<paths;path++){
    const rand=random(seed + Math.imul(path,0x9e3779b9));
    let balance=start, high=start, watermark=start, profit=0, best=0, worst=0, paid=0;
    let dayCount=0, streak=0, longest=0, level=normal, shifts=0;
    let failed=false, touched=false, brokeFloor=false;
    const state={level:normal,streak:0,reducing:false};
    const updateTier=()=>{
      if (!risk) return;
      const dd=(risk.ddMode==='start'?start:high)-balance;
      let next=state.level;
      for(const step of levels) if(dd>=cents(step.at)) next=Math.min(next,step.i);
      if (next!==level) shifts++;
      level=next;
    };
    const checkFloor=()=>{
      if (balance<=watermark-allowance) failed=brokeFloor=true;
    };
    while(dayCount<days.length && !failed){
      const block = sample==='week' ? weeks[Math.floor(rand()*weeks.length)] : null;
      for(let i=0;i<(block?.length ?? 1) && dayCount<days.length && !failed;i++){
        const group=block ? block[i] : sample==='day' ? days[Math.floor(rand()*days.length)] : days[dayCount];
        const before=balance;
        updateTier();
        for(let k=0;k<group.length;k++){
          const pnl=sample==='trade' ? pool[Math.floor(rand()*pool.length)] : group[k];
          profit+=pnl; balance+=pnl;
          best=Math.max(best,profit); worst=Math.max(worst,best-profit);
          high=Math.max(high,balance);
          if(floor==='close') watermark=high;
          checkFloor();
          streak=pnl<0 ? streak+1 : 0; longest=Math.max(longest,streak);
          if(risk?.tierUpdate==='live') updateTier();
          const limit=risk ? Math.min(dll || Infinity,caps[level]) : dll;
          if(limit>0 && balance-before<=-limit) {
            touched=true;
            if(hard) failed=true;
            break;
          }
          if(failed) break;
        }
        dayCount++;
        if(failed) break;
        if(risk) advanceTier(state,(balance-before)/100,risk,normal);
        if(floor==='eod') watermark=Math.max(watermark,balance);
        // Withdraw only earned surplus. A payout does not lower a trailing floor.
        if(payout && dayCount%every===0){
          const cash=Math.min(cents(payout),Math.max(0,balance-start));
          paid+=cash; balance-=cash; checkFloor();
        }
      }
    }
    if(failed) breaches++;
    if(touched) dailyHits++;
    if(brokeFloor) floorHits++;
    if(profit>0) profits++;
    if(paid) withdrawals++;
    if(shifts) moved++;
    balances.push(balance); nets.push(profit); payouts.push(paid); drawdowns.push(worst);
    streaks.push(longest); changes.push(shifts);
  }
  return {paths,seed,units,days:days.length,trades:pool.length,breach:frequency(breaches,paths),
    floor:frequency(floorHits,paths),daily:frequency(dailyHits,paths),positive:frequency(profits,paths),
    withdrew:frequency(withdrawals,paths),changed:frequency(moved,paths),changes:summary(changes,1),
    balance:summary(balances),net:summary(nets),payout:summary(payouts),dd:summary(drawdowns),
    streak:summary(streaks,1),groupDD:summary(drawdowns.map(v=>v*copies)),groupNet:summary(nets.map(v=>v*copies))};
}
