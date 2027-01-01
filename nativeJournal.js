// The desktop journal keeps working when no journal window is mounted.
import { takesBalance } from './src/lib/balance.js';
import { applyConnectBatch } from './src/lib/connectSync.js';
import { foldCopies } from './src/lib/sameAccount.js';
import { matchShot, pickTrade } from './src/lib/shotMatch.js';
import { shotDoubt, shotKey } from './src/lib/tradeRecord.js';
import { linkedTrades, shareTargets } from './src/lib/linkedTrades.js';
import { allRules, allTiers } from './src/lib/riskRules.js';
import { setHomeTimeZone, homeTimeZone } from './src/lib/stats.js';

export function fileShots(state, batch, now = Date.now()) {
  const done = new Set();
  for (const item of batch.items) {
    if (done.size >= 20) break;
    const link = '/api/data/images/' + item.id;
    if (state.trades.some(t => t.screenshots?.some(x => shotKey(x) === item.id)) ||
        Object.values(state.diary || {}).some(day => day.images?.some(i => i.id === item.id))) {
      done.add(item.id);
      continue;
    }
    const match = matchShot(item.takenAt, batch.daysOnly ? [] : state.trades, {after:batch.after});
    const symbol = item.name.match(/RoninFlowX_([A-Z0-9]+)_/i)?.[1] || '';
    const trade = pickTrade(match, symbol);
    if (trade) {
      const targets = shareTargets(state.settings.reviewSync, state.accounts, trade.accountId);
      for (const t of [trade, ...linkedTrades(trade, state.trades, targets)]) {
        t.screenshots = [...new Set([...(t.screenshots || []), link])];
        t.shotInfo = {...(t.shotInfo || {}), [item.id]: {name:item.name, at:item.takenAt, auto:true, doubt:shotDoubt(match, trade, symbol)}};
      }
    } else {
      if (!batch.daysOnly && now - item.takenAt < (batch.after + 10) * 60000) continue;
      const day = ((state.diary ||= {})[match.day] ||= {});
      (day.images ||= []).push({id:item.id, name:item.name, size:item.size,
        addedAt:new Date(item.takenAt).toISOString(), caption:symbol, auto:true});
    }
    done.add(item.id);
  }
  return done;
}

export function nativeJournal(data, connect, shots, log, riskApi) {
  shots.managed = true;
  let lastMinute = -1, lastVersion = -1, cursor = 0, lastHeartbeat='';
  return () => {
    try {
      const {version,json} = data.current();
      if (!json) return; // Keep the durable inbox until the first journal is initialized.
      const batch = shots.batch();
      const seq = connect.cursor();
      const live=connect.balances?.() || [];
      const heartbeat=JSON.stringify(live);
      const minute = Math.floor(Date.now()/60000);
      if (lastMinute === minute && lastVersion === version && cursor === seq && !batch.items.length && lastHeartbeat===heartbeat) return;
      let state = JSON.parse(json);
      state.settings ||= {};
      setHomeTimeZone(state.settings.timeZone);
      cursor = state.settings.connect?.cursor || 0;
      const saved=state.settings.sync?.balances || {};
      const balances=live.filter(b=>{
        const prev=saved[b.account];
        return b.account && takesBalance(state,b.account,b.balance) &&
          (!prev || Number(prev.balance)!==Number(b.balance) || Number(prev.openPnl || 0)!==Number(b.openPnl || 0) ||
            Number(prev.closedPnl || 0)!==Number(b.closedPnl || 0) || Date.parse(b.at)-Date.parse(prev.at)>=300000);
      });
      if (seq !== cursor || balances.length) {
        const rows = connect.since(cursor > seq ? 0 : cursor);
        state = applyConnectBatch(state, rows, seq, balances).next;
      }
      const whole = foldCopies(state), folded = whole !== state;
      state = whole;
      const done = fileShots(state, batch);
      if (folded || seq !== cursor || balances.length || done.size) {
        if (!data.commit(state, version)) return;
        if (done.size) shots.filed(done);
      }
      // Publish only committed rules. A stale or closing window cannot override
      // a newer plan. Re-evaluate at day boundaries even without new fills.
      if (riskApi && state.accounts?.length && Array.isArray(state.trades)) {
        riskApi.publish({tz:homeTimeZone(), accounts:allRules(state), tiers:allTiers(state)});
      }
      lastMinute = minute;
      lastVersion = data.current().version;
      cursor = seq;
      lastHeartbeat=heartbeat;
    } catch (e) { log('[native journal] retrying inbox: ' + e.message); }
  };
}
