// Local, optional journal pairing. Neither process opens the other's files for writing.
// Only the standalone server that owns the configured on-disk snapshot can receive edits.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { foldCopies } from './src/lib/sameAccount.js';
import { annotated } from './src/lib/connectSync.js';

const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const photo = /^img_[a-z0-9_]{4,60}$/i;
const mime = {'.png':'image/png','.jpg':'image/jpeg','.gif':'image/gif','.bmp':'image/bmp','.webp':'image/webp'};
const digest = data => crypto.createHash('sha256').update(data).digest('hex');
const atomic = (file,bytes) => {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temp = file+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,bytes,{mode:0o600,flush:true});
  fs.renameSync(temp,file);
};

export function imageIds(state) {
  const ids = new Set();
  for (const t of state.trades || []) for (const item of t.screenshots || [])
    for (const url of typeof item==='string' ? [item] : [item?.src,item?.orig]) {
    const id = String(url).match(/^\/api\/data\/images\/(img_[a-z0-9_]{4,60})$/i)?.[1];
    if (id) ids.add(id);
  }
  for (const day of Object.values(state.diary || {}))
    for (const item of day.images || []) for (const id of [item.id,item.orig]) if (photo.test(id)) ids.add(id);
  return ids;
}

function files(dir) {
  if (!fs.existsSync(dir)) return new Map();
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Unexpected journal image folder');
  const list = new Map();
  for (const f of fs.readdirSync(dir,{withFileTypes:true})) {
    const ext = path.extname(f.name), id = path.basename(f.name,ext);
    if (f.isFile() && photo.test(id) && mime[ext]) list.set(id,{file:path.join(dir,f.name),ext});
  }
  return list;
}

/** Count a field both journals changed, and keep both versions so you can pick one. */
function note(report,path,left,right) {
  report.conflicts++;
  if (report.list && report.list.length<100) report.list.push({path,left,right});
}
// Keep the existing copy on each side of a simultaneous edit. Other independent
// fields can still converge. Never propagate a journal record deletion automatically.
function fields(base, left, right, report, key='', path=[]) {
  if (same(left,right)) return [left,right,left];
  if (same(left,base)) return [right,right,right];
  if (same(right,base)) return [left,left,left];
  if (object(left) && object(right)) {
    const l={},r={},next={};
    for (const k of new Set([...Object.keys(left),...Object.keys(right)])) {
      if (['__proto__','prototype','constructor'].includes(k)) continue;
      [l[k],r[k],next[k]]=fields(base?.[k],left[k],right[k],report,k,[...path,k]);
    }
    return [l,r,next];
  }
  if (['screenshots','images','tags'].includes(key) && Array.isArray(left) && Array.isArray(right)) {
    const byId = x => x?.id || x;
    const entries = new Map(left.map(x=>[byId(x),x]));
    for (const item of right) {
      if (entries.has(byId(item)) && !same(entries.get(byId(item)),item)) {
        note(report,path,left,right); return [left,right,base];
      }
      entries.set(byId(item),item);
    }
    const joined = [...entries.values()];
    return [joined,joined,joined];
  }
  if (base===undefined && (!left || !right) && typeof left!=='number' && typeof right!=='number') {
    const v=left || right; return [v,v,v];
  }
  note(report,path,left,right);
  return [left,right,base];
}

// What belongs to one app only: its own broker feed and balances, its upgrade steps, and what you are looking at now.
const OWN_SETTINGS=new Set(['sync','connect','migrations','account','dashRange']);
const OWN_ACCOUNT=new Set(['autoSync','syncDisabled','rfxSyncedAt']);
const OWN_TOP=new Set(['trades','diary','reviews','notebook','accounts','settings','notifications','version']);
const PRIVATE=/^(requestsUsed|api_?key|token|secret|password)$/i;
const BLOCKED=new Set(['__proto__','prototype','constructor']);
const without=(o,skip)=>Object.fromEntries(Object.entries(o || {}).filter(([k])=>!skip.has(k)));

/**
 * One value both journals hold, merged against what they last agreed on, so a change or a removal on either side
 * carries over. `lead` ('left' or 'right') wins where both changed the same thing, so the two always end up equal.
 */
function agree(base,l,r,lead) {
  if (same(l,r)) return l;
  if (base!==undefined) { if (same(l,base)) return r; if (same(r,base)) return l; }
  if (l===undefined || r===undefined) return base===undefined ? (l===undefined ? r : l) : lead==='left' ? l : r;
  if (object(l) && object(r)) {
    const out={}, b=object(base) ? base : {};
    for (const k of new Set([...Object.keys(l),...Object.keys(r)])) {
      if (BLOCKED.has(k) || PRIVATE.test(k)) continue;
      const v=agree(b[k],l[k],r[k],lead); if (v!==undefined) out[k]=v;
    }
    return out;
  }
  const rows=list=>Array.isArray(list) && list.every(x=>object(x) && x.id!=null) && new Map(list.map(x=>[String(x.id),x]));
  const a=rows(l), b=rows(r), o=rows(base) || new Map();
  if (!a || !b) return lead==='left' ? l : r;
  return [...new Set([...a.keys(),...b.keys()])].map(id=>agree(o.get(id),a.get(id),b.get(id),lead)).filter(x=>x!==undefined);
}
/** Put a side's own keys and counters back into the agreed value. */
function own(value,mine) {
  if (!object(value) || !object(mine)) return value;
  const out={...value};
  for (const k of Object.keys(mine)) if (PRIVATE.test(k)) out[k]=mine[k]; else if (k in out) out[k]=own(out[k],mine[k]);
  return out;
}
const bare=v=>Array.isArray(v) ? v.map(bare) : object(v) ? Object.fromEntries(Object.entries(v).filter(([k])=>!PRIVATE.test(k)).map(([k,x])=>[k,bare(x)])) : v;

/** Settings, account limits and every list outside the trades: strategies, tags, templates, payouts, backtests, chats … */
function shareRest(local,remote,left,right,prior) {
  const known=prior.trades?.length || 0;
  // A journal that was reset or reinstalled must not hand its defaults to the other one.
  const reset=s=>known>=10 && s.trades.length<known/2;
  const fresh=!prior.shared || reset(local) || reset(remote), old=fresh ? {} : prior.shared;
  const lead=reset(local) ? 'right' : reset(remote) || known || local.trades.length>=remote.trades.length ? 'left' : 'right';
  const shared={top:{},settings:{},accounts:{}};
  for (const k of new Set([...Object.keys(local),...Object.keys(remote)])) {
    if (OWN_TOP.has(k) || BLOCKED.has(k)) continue;
    const v=agree(old.top?.[k],bare(local[k]),bare(remote[k]),lead);
    if (v===undefined) { delete left[k]; delete right[k]; continue; }
    shared.top[k]=v; left[k]=own(v,local[k]); right[k]=own(v,remote[k]);
  }
  const ls=bare(without(local.settings,OWN_SETTINGS)), rs=bare(without(remote.settings,OWN_SETTINGS));
  for (const k of new Set([...Object.keys(ls),...Object.keys(rs)])) {
    // Rules enforced on live orders: with nothing agreed yet, the ones already in force here stay.
    const v=agree(old.settings?.[k],ls[k],rs[k],fresh && k==='riskEnforce' && !reset(local) ? 'left' : lead);
    if (v!==undefined) shared.settings[k]=v;
  }
  const settings=mine=>({...Object.fromEntries(Object.entries(mine || {}).filter(([k])=>OWN_SETTINGS.has(k))),
    ...Object.fromEntries(Object.entries(shared.settings).map(([k,v])=>[k,own(v,mine?.[k])]))});
  if (local.settings || remote.settings) { left.settings=settings(local.settings); right.settings=settings(remote.settings); }
  const L=new Map(left.accounts.map(a=>[a.id,a])), R=new Map(right.accounts.map(a=>[a.id,a]));
  for (const id of new Set([...L.keys(),...R.keys()])) {
    const l=L.get(id), r=R.get(id), was=old.accounts?.[id];
    if (!l || !r) {
      if (was) { shared.accounts[id]=was; continue; } // removed on one side: not brought back, not removed for you
      const copy={...without(l || r,OWN_ACCOUNT),autoSync:false};
      (l ? R : L).set(id,copy); shared.accounts[id]=without(copy,OWN_ACCOUNT); continue;
    }
    const a=without(l,OWN_ACCOUNT), b=without(r,OWN_ACCOUNT);
    // Older versions wrote the trader's own limits over the firm's here. The standalone copy still has the firm's.
    if (!was && l.rfxSyncedAt) for (const k of ['maxDrawdown','profitTarget']) if (Number(b[k])>0) a[k]=b[k];
    const v=shared.accounts[id]=agree(was,a,b,lead);
    const mine=x=>Object.fromEntries(Object.entries(x).filter(([k])=>OWN_ACCOUNT.has(k)));
    L.set(id,{...v,...mine(l)}); R.set(id,{...v,...mine(r)});
  }
  left.accounts=[...L.values()]; right.accounts=[...R.values()];
  return shared;
}

export function reconcile(local, remote, prior = {}) {
  local=foldCopies(local); remote=foldCopies(remote);
  const report={conflicts:0,list:[]}, base={}, left={...local}, right={...remote};
  const unique = list => {
    const byId = new Map();
    for (const row of list) {
      if (!row.id || byId.has(row.id)) throw Error('Missing or ambiguous journal row ID');
      byId.set(row.id,row);
    }
    return byId;
  };
  for (const key of ['trades','diary','reviews','notebook']) {
    const trades=key==='trades';
    const rows = s => trades ? unique(s.trades) : new Map(Object.entries(s[key] || {}));
    const a=rows(local), b=rows(remote);
    const old = new Map(prior[key] || []), next=new Map();
    // Independent connector runs can generate distinct journal IDs for the same execution.
    if (trades) {
      const aliases = t => ['atasId','connId'].filter(k=>t[k]).map(k=>JSON.stringify([k,t.accountId,t[k]]));
      const known=new Map();
      for (const [id,t] of a) for (const k of aliases(t)) known.set(k,known.has(k) ? null : id);
      for (const [id,t] of [...b]) if (!a.has(id)) {
        const found=new Set(aliases(t).map(k=>known.get(k)).filter(Boolean));
        // ATAS and the platform can see the same completed trade before
        // either journal has seen the other's provider identifier.
        if (!found.size && (t.atasId || t.connId)) {
          for (const [key,l] of a) {
            if (b.has(key) || !(l.atasId && t.connId || l.connId && t.atasId)) continue;
            if (l.atasId && t.atasId && l.atasId!==t.atasId || l.connId && t.connId && l.connId!==t.connId) continue;
            if (l.accountId===t.accountId && l.symbol===t.symbol && l.direction===t.direction &&
                l.qty===t.qty && l.entry===t.entry && l.exit===t.exit &&
                Math.abs(l.entryPrice-t.entryPrice)<0.0001 && Math.abs(l.exitPrice-t.exitPrice)<0.0001) found.add(key);
          }
        }
        if (found.size!==1) continue;
        const match=[...found][0];
        if (b.has(match)) continue;
        b.delete(id); b.set(match,{...t,id:match});
      }
    }
    // Broker fills re-paired here: the old trade is wrong there too, unless you wrote on it.
    if (trades) {
      const replaced=new Set(local.settings?.connect?.replaced || []);
      for (const [id,t] of [...b]) if (t.connId && replaced.has(t.connId) && !a.has(id) && !t.atasId && !annotated(t)) { b.delete(id); old.delete(id); }
    }
    const addedLeft=[],addedRight=[];
    for (const id of new Set([...a.keys(), ...b.keys()])) {
      const l=a.get(id),r=b.get(id);
      if (!l || !r) {
        if (old.has(id)) { next.set(id,old.get(id)); continue; }
        if (!l) { a.set(id,r); addedLeft.push(id); }
        if (!r) { b.set(id,l); addedRight.push(id); }
        next.set(id,l||r);
      } else {
        if (trades && l.accountId!==r.accountId) throw Error('Journal account mismatch');
        const [x,y,z]=fields(old.get(id),l,r,report,'',[key,id]);
        a.set(id,x); b.set(id,y); next.set(id,z);
      }
    }
    const materialize = (rows,added) => {
      if (!trades) return Object.fromEntries(rows);
      const ids=new Set(added);
      return [...added.map(id=>rows.get(id)), ...[...rows].filter(([id])=>!ids.has(id)).map(([,t])=>t)];
    };
    left[key]=materialize(a,addedLeft);
    right[key]=materialize(b,addedRight);
    base[key]=[...next];
  }
  // A trade always has its account, even one removed on this side. Credentials, broker balances and
  // connection cursors are never shared.
  for (const [target,source] of [[left,remote],[right,local]]) {
    const accounts=unique(target.accounts);
    const needed=new Set(target.trades.map(t=>t.accountId));
    for (const a of source.accounts) if (needed.has(a.id) && !accounts.has(a.id)) {
      const {id,name,phase,market,plan,status,initial,broker,createdAt}=a;
      accounts.set(id,{id,name,phase,market,plan,status,initial,broker,createdAt,autoSync:false});
    }
    target.accounts=[...accounts.values()];
  }
  base.shared=shareRest(local,remote,left,right,prior);
  return {left,right,base,report};
}

/**
 * Settle one conflict: tell the next sync which side already had the agreed value, so the other side's change wins.
 * `side` is 'left' (the built-in journal) or 'right' (the standalone one). Returns the prior state to save.
 */
export function settle(prior, item, side) {
  const [key,id,...rest]=item.path, rows=new Map(prior[key] || []), agreed=side==='left' ? item.right : item.left;
  const put=(row,p)=>{
    if (!p.length) return agreed;
    const copy=object(row) ? {...row} : {};
    copy[p[0]]=put(copy[p[0]],p.slice(1));
    return copy;
  };
  rows.set(id,put(rows.get(id),rest));
  return {...prior,[key]:[...rows]};
}
const KEEP=6, DAYS=7;

export function standaloneSync(dir,data,notify) {
  let config=null, busy=false, previous='', retry=false;
  const state={on:false,status:'Off',okAt:null,lastTry:null,conflicts:[],missing:0};
  const say=notify;
  notify=message=>{state.status=message;say(message);};
  const syncDir=path.join(dir,'sync');
  const priorFile=folder=>path.join(syncDir,digest(folder)+'.json');
  /** Both journals as they were before a sync changed them, so any sync can be undone: the newest few, and each day's first. */
  const snapshot=(local,peer)=>{
    const at=new Date().toISOString().replace(/[:.]/g,'-');
    atomic(path.join(syncDir,'before-'+at+'.json'),JSON.stringify({at:new Date().toISOString(),local,standalone:peer}));
    const list=fs.readdirSync(syncDir).filter(f=>/^before-[\dTZ-]+\.json$/.test(f)).sort();
    const day=f=>f.slice(7,17), days=[...new Set(list.map(day))].slice(-DAYS);
    const first=new Set(days.map(d=>list.find(f=>day(f)===d)));
    for (const f of list.slice(0,-KEEP)) if (!first.has(f)) fs.rmSync(path.join(syncDir,f),{force:true});
  };
  const tick=async()=>{
    const pair=config;
    if (busy || !pair) return;
    busy=true; state.lastTry=new Date().toISOString();
    try {
      const current=data.current();
      if (!current.json) return notify('Open the built-in journal to initialize it');
      const peerFile=path.join(pair.folder,'journal.json');
      const signature=current.version+'|'+fs.statSync(peerFile).mtimeMs;
      if (signature===previous && !retry) { state.okAt=state.lastTry; return; }
      const peer=JSON.parse(fs.readFileSync(peerFile,'utf8'));
      if (!peer.state?.trades || !peer.savedAt) throw Error('Standalone journal unavailable');
      const file=priorFile(pair.folder);
      const prior=fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : {};
      const local=JSON.parse(current.json);
      const nativeImages=data.imageDir, peerImages=path.join(pair.folder,'images');
      const a=files(nativeImages), b=files(peerImages);
      // Both folder watchers can import the same capture under different IDs.
      // Match only identical bytes, and keep the existing standalone link.
      const localCopy=structuredClone(local);
      for (const [day,d] of Object.entries(localCopy.diary || {})) {
        const other=peer.state.diary?.[day]?.images || [];
        for (const img of d.images || []) {
          if (!img.auto || !a.has(img.id) || b.has(img.id)) continue;
          const twins=other.filter(o=>o.auto && o.name===img.name && o.size===img.size && b.has(o.id));
          if (twins.length===1 && fs.readFileSync(a.get(img.id).file).equals(fs.readFileSync(b.get(twins[0].id).file))) {
            Object.assign(img,twins[0]);
          }
        }
      }
      const {left,right,base,report}=reconcile(localCopy,peer.state,prior);
      let missing=0, pending=[];
      for (const id of imageIds(left)) {
        if (a.has(id)) continue;
        const f=b.get(id);
        if (!f) { missing++; continue; }
        if (fs.statSync(f.file).size > 40e6) { missing++; continue; }
        const dest=path.join(nativeImages,id+f.ext);
        atomic(dest,fs.readFileSync(f.file));
        a.set(id,{file:dest,ext:f.ext});
      }
      for (const id of imageIds(right)) if (!b.has(id) && a.has(id)) pending.push(id);
      if (pair!==config || current.version!==data.current().version) return;
      if (!same(local,left) || !same(peer.state,right)) snapshot(local,peer.state);
      const push=!same(peer.state,right) || pending.length;
      if (push) {
        const request=async(p,opts={})=>{
          const response=await fetch(pair.url+p,{...opts,redirect:'error',signal:AbortSignal.timeout(5000)});
          if (!response.ok) throw Error('Waiting for standalone journal');
          return response.json();
        };
        const health=await request('/healthz');
        if (health.app!=='trade-journal' || health.funnel) throw Error('Unrecognized standalone app');
        const check=await request('/api/data/state');
        if (check.version!==peer.version || check.savedAt!==peer.savedAt || !same(check.state,peer.state))
          throw Error('Standalone journal changed');
        for (const id of pending) {
          if (pair!==config) return;
          const f=a.get(id);
          await request('/api/data/images/'+id,{method:'PUT',headers:{'Content-Type':mime[f.ext]},body:fs.readFileSync(f.file)});
        }
        if (pair!==config || current.version!==data.current().version) return;
        if (!same(peer.state,right))
          await request('/api/data/state',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:right,baseVersion:peer.version})});
      }
      if (pair!==config || current.version!==data.current().version) return;
      if (!same(local,left) && !data.commit(left,current.version)) return;
      if (!same(base,prior)) atomic(file,JSON.stringify(base));
      previous=signature; retry=!!missing;
      state.okAt=new Date().toISOString(); state.missing=missing;
      state.conflicts=report.list.map((c,i)=>({...c,id:i,name:nameOf(c.path,left)}));
      notify(report.conflicts ? report.conflicts+' conflicting fields kept separately' :
        missing ? missing+' images missing from both copies' : 'Up to date');
    } catch { retry=true; notify('Waiting for standalone journal · local saves continue'); }
    finally { busy=false; }
  };
  /** What a conflict is about, in words. */
  const nameOf=([key,id,...rest],s)=>{
    const t=key==='trades' && s.trades.find(x=>x.id===id);
    return (t ? `${t.symbol} ${t.direction || ''} ${String(t.entry || '').slice(0,16).replace('T',' ')}` : key==='diary' ? 'Diary '+id : key==='reviews' ? 'Review '+String(id).split(':').pop() : 'Notebook')+' · '+(rest.join(' › ') || 'entry');
  };
  return {tick,
    status:()=>({...state,snapshots:fs.existsSync(syncDir) ? fs.readdirSync(syncDir).filter(f=>/^before-[\dTZ-]+\.json$/.test(f)).sort().reverse() : []}),
    /** Keep one side of a conflict in both journals. */
    async resolve(id,side) {
      const item=state.conflicts.find(c=>c.id===id);
      if (!config || !item || !['left','right'].includes(side)) return {ok:false,error:'That conflict is no longer open.'};
      if (busy) return {ok:false,error:'A sync is running. Try again in a moment.'};
      const file=priorFile(config.folder);
      if (!fs.existsSync(file)) return {ok:false,error:'Sync once before choosing.'};
      atomic(file,JSON.stringify(settle(JSON.parse(fs.readFileSync(file,'utf8')),item,side)));
      previous=''; await tick();
      return {ok:!state.conflicts.some(c=>same(c.path,item.path)),error:'Not settled yet. The standalone journal has to be running.'};
    },
    configure({folder,url,enabled}) {
    config=null; previous=''; state.on=!!enabled; state.conflicts=[]; state.okAt=null;
    if (!enabled) return notify('Off');
    if (!folder || path.resolve(folder)===path.resolve(dir)) return notify('Standalone folder unavailable');
    const parsed=URL.parse(url);
    if (!parsed || parsed.protocol!=='http:' || !['localhost','127.0.0.1'].includes(parsed.hostname) || !parsed.port || parsed.username || parsed.password)
      return notify('Local standalone address required');
    config={folder,url:'http://127.0.0.1:'+parsed.port};
    notify('Checking'); void tick();
  }};
}
