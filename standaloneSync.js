// Local, optional journal pairing. Neither process opens the other's files for writing.
// Only the standalone server that owns the configured on-disk snapshot can receive edits.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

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

export function reconcile(local, remote, prior = {}) {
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
  // Only create a missing account for imported trades. Never share settings,
  // active risk rules, credentials, broker balances or connection cursors.
  for (const [target,source] of [[left,remote],[right,local]]) {
    const accounts=unique(target.accounts);
    const needed=new Set(target.trades.map(t=>t.accountId));
    for (const a of source.accounts) if (needed.has(a.id) && !accounts.has(a.id)) {
      const {id,name,phase,market,plan,status,initial,broker,createdAt}=a;
      accounts.set(id,{id,name,phase,market,plan,status,initial,broker,createdAt,autoSync:false});
    }
    target.accounts=[...accounts.values()];
  }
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
const KEEP=8;

export function standaloneSync(dir,data,notify) {
  let config=null, busy=false, previous='', retry=false;
  const state={on:false,status:'Off',okAt:null,lastTry:null,conflicts:[],missing:0};
  const say=notify;
  notify=message=>{state.status=message;say(message);};
  const syncDir=path.join(dir,'sync');
  const priorFile=folder=>path.join(syncDir,digest(folder)+'.json');
  /** Both journals as they were before a sync changed them, so any sync can be undone. The newest few are kept. */
  const snapshot=(local,peer)=>{
    const at=new Date().toISOString().replace(/[:.]/g,'-');
    atomic(path.join(syncDir,'before-'+at+'.json'),JSON.stringify({at:new Date().toISOString(),local,standalone:peer}));
    const list=fs.readdirSync(syncDir).filter(f=>/^before-[\dTZ-]+\.json$/.test(f)).sort();
    for (const f of list.slice(0,-KEEP)) fs.rmSync(path.join(syncDir,f),{force:true});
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
