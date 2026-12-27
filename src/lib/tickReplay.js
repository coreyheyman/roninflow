// Independent order scenario. The strategy run and its recorded P&L are immutable.
export function validateTape(bars, ticks) {
  if (!bars?.length || bars.length > 360) throw Error('Choose a trade spanning at most six hours.');
  if (!ticks?.length) throw Error('No recorded trades for this window.');
  let i = 0, last = -Infinity;
  let next = bars[0][0];
  const same = (a,b) => Number.isFinite(b) && Math.abs(a-b) <= 1e-9 * Math.max(1, Math.abs(b));
  for (const [time, open, high, low, close, volume] of bars) {
    if (time !== next) throw Error('A missing minute or session break interrupts this trade.');
    next += 60;
    const first = i;
    let hi = -Infinity, lo = Infinity, size = 0;
    while (i < ticks.length && ticks[i][0] < (time+60)*1000) {
      const [ms,p,q] = ticks[i++];
      if (!Number.isSafeInteger(ms) || ms < last || ms < time*1000 || !Number.isFinite(p) || !Number.isFinite(q) || !(q>0))
        throw Error('Invalid or out-of-sequence trade data.');
      last = ms;
      hi = Math.max(hi,p); lo = Math.min(lo,p); size += q;
    }
    if (first===i || !same(ticks[first][1],open) || !same(hi,high) || !same(lo,low) ||
        !same(ticks[i-1][1],close) || !same(size,volume))
      throw Error('Trade prices or volume differ from the backtest at ' + new Date(time*1000).toLocaleString() + '. Check coverage and contract adjustments.');
  }
  if (i !== ticks.length) throw Error('Trade data outside the requested window.');
}

export function replayTrade(trade, ticks, {latency=0, spread=0, ahead=0, participation=100}={}) {
  const {replay:r, d:dir, q:qty} = trade;
  validateTape(r.bars,ticks);
  if (![latency,spread,ahead,participation].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      participation<1 || participation>100 || !(r.tick>0) || !(r.pv>0) || !Number.isSafeInteger(qty) || qty<1)
    throw Error('Use nonnegative whole numbers and 1–100% participation.');
  const arrival = r.bars[0][0]*1000 + latency;
  const expiry = (r.bars[Math.min(r.bars.length,r.expire)-1][0]+60)*1000;
  let stopActivated=false, entered=0, exited=0, entryCost=0, exitValue=0, triggered=false, closing=false;
  // The stop as it moves: a trailing stop follows every trade, and break-even moves once.
  let stop=r.stop ?? null, moved='', best=null, peak=null;
  const forced=r.forced ? r.forced.at*1000 : Infinity;
  const moves=[];
  const follow=p=>{
    best=best==null ? p : dir>0 ? Math.max(best,p) : Math.min(best,p);
    const lift=(level,why)=>{ if (stop==null || (level-stop)*dir>1e-9) { stop=level; moved=why; } };
    if (r.be && (best-(r.ref??entryCost/entered))*dir>=r.be.at-1e-9) lift(r.be.to,'Break-even');
    if (r.trail>0) lift(best-dir*r.trail,'Trail');
    if (stop!==peak) { peak=stop; if (moved) moves.push(stop); }
  };
  const queues = {entry:ahead, target:ahead};
  const fills=[];
  for (const [ms,p,size,side] of ticks) {
    if (ms < arrival) continue;
    const available = Math.floor(size * participation/100);
    // Side is the aggressor. An unknown-side touch cannot confirm passive volume.
    const passive = (key,sign,level) => {
      const diff=(p-level)*sign;
      if (diff>0 || (diff===0 && side!==-sign)) return 0;
      if (diff<0) queues[key]=0;
      const consumed=Math.min(size,queues[key]);
      queues[key]-=consumed;
      return Math.min(available,Math.floor(size-consumed));
    };
    // Treat a known aggressor print as its side's quote. Unknown side pays the full spread.
    const take = sign => p + sign*(r.slip + (side===sign ? 0 : spread*r.tick));
    const held=entered-exited;
    if (held>0) {
      if (stop!=null && (p-stop)*dir<=0) triggered=true;
      const due=!triggered && ms>=forced && !r.forced.last;
      const target = !triggered && r.target!=null && (p-r.target)*dir>=0;
      if (triggered || due || target) {
        if (triggered || due) closing=true;
        const n=Math.min(held, triggered || due ? available : passive('target',-dir,r.target));
        if (n>0) {
          const price=triggered || due ? take(-dir) : r.target;
          closing=true;
          exited+=n; exitValue+=n*price;
          fills.push({ms,price,n,kind:triggered?moved||'Stop':due?r.forced.why:'Target'});
        }
        if (exited===entered) break;
        continue;
      }
      // Only a later trade can hit the moved stop.
      follow(p);
    }
    if (closing || entered===qty || ms>=expiry || ms>=forced) continue;
    if (r.type==='stop' && (p-r.price)*dir<0 && !entered && !stopActivated) continue;
    if (r.type==='stop') stopActivated=true;
    const limit=r.type==='limit';
    const n=Math.min(qty-entered,limit ? passive('entry',dir,r.price) : available);
    if (n<=0) continue;
    const price=limit ? r.price : take(dir);
    entered+=n; entryCost+=n*price;
    // A delayed entry through the original protective stop is already triggered.
    // Never reuse the entry print as liquidity for the exit.
    if (stop!=null && (p-stop)*dir<=0) triggered=closing=true;
    else if (best==null) best=p;
    fills.push({ms,price,n,kind:'Entry'});
  }
  // The session's or data's last trade closes what is left, as the backtest's last bar did.
  if (r.forced?.last && entered>exited && ticks.length) {
    const [ms,p]=ticks[ticks.length-1], n=entered-exited, price=p-dir*(r.slip+spread*r.tick);
    exited+=n; exitValue+=n*price;
    fills.push({ms,price,n,kind:r.forced.why});
  }
  const avg=entered?entryCost/entered:null;
  const net=exited ? (exitValue-avg*exited)*dir*r.pv-(trade.fee||0)*exited/qty : null;
  return {entered,exited,avg,net,open:entered-exited,fills,stop,moves:moves.length};
}

const cents = n => Math.round(n*100)/100;
/** Why a trade could not be checked, short enough to group by. */
function reason(message) {
  const m=String(message || '');
  if (/differ from the backtest/.test(m)) return 'Recorded trades do not match the bars';
  if (/missing minute|session break/i.test(m)) return 'A missing minute or session break';
  if (/six hours/.test(m)) return 'Longer than six hours';
  return m.replace(/\.? No bar estimates substituted\.?$/,'').slice(0,140) || 'Recorded trades are unavailable';
}
/**
 * Every trade of a backtest through its recorded trades, one after another. The backtest itself never changes.
 * `load(from,to)` returns {ticks,source}. Nothing is estimated: a trade without a complete tape is counted, with its reason.
 * `same` counts trades within a cent, `flipped` winners that became losers or the reverse.
 */
export async function replayAll(trades, config, load, {signal, onProgress} = {}) {
  const out={total:trades.length,done:0,checked:0,unfilled:0,partial:0,backtest:0,ticks:0,same:0,better:0,worse:0,flipped:0,
    dual:0,dualBacktest:0,dualTicks:0,missing:{},sources:[],rows:[],stopped:false};
  const sources=new Set();
  for (const trade of trades) {
    if (signal?.aborted) { out.stopped=true; break; }
    const row={e:trade.e,d:trade.d,pnl:trade.pnl,net:null,why:''};
    try {
      const bars=trade.replay?.bars;
      if (!bars?.length) throw Error(trade.x-trade.e>=21600 ? 'Longer than six hours' : 'Older than the latest 300 trades');
      const data=await load(bars[0][0],bars.at(-1)[0]+60);
      const r=replayTrade(trade,data.ticks,config);
      sources.add(data.source);
      if (r.open>0) { out.partial++; row.why='Exit not completed'; }
      else {
        // An entry the tape never fills is a trade that would not have happened.
        const net=r.entered ? cents(r.net) : 0;
        if (!r.entered) { out.unfilled++; row.why='Entry never filled'; }
        else if (r.entered<trade.q) row.why='Filled '+r.entered+' of '+trade.q;
        row.net=net;
        out.checked++; out.backtest+=trade.pnl; out.ticks+=net;
        const diff=net-trade.pnl;
        if (Math.abs(diff)<0.011) out.same++; else if (diff>0) out.better++; else out.worse++;
        if (net*trade.pnl<0) out.flipped++;
        if (trade.ambiguous) { out.dual++; out.dualBacktest+=trade.pnl; out.dualTicks+=net; }
      }
    } catch (e) {
      if (signal?.aborted) { out.stopped=true; break; }
      row.why=reason(e.message);
      out.missing[row.why]=(out.missing[row.why] || 0)+1;
    }
    out.rows.push(row);
    out.done++;
    onProgress?.(out.done,out.total);
  }
  for (const k of ['backtest','ticks','dualBacktest','dualTicks']) out[k]=cents(out[k]);
  out.sources=[...sources];
  return out;
}
