import {useState, useEffect} from 'react';
import {useStore} from '../store/store';
import {tierOf, rulesFor} from '../lib/riskEnforce';
import {PlaybookSettings} from './Playbook';
import RiskEnforce from './RiskEnforce';

export default function AccountRiskEditor() {
  const {state,storage,saveNow,addAccount} = useStore();
  const query = new URLSearchParams(location.hash.split('?')[1]);
  const id = query.get('account') || '';
  const [show,setShow] = useState(false);
  const [initial,setInitial] = useState('');
  const ready = storage.mode === 'server';
  useEffect(()=>{
    const flush = async e=>{
      if(e.source !== window.parent || e.data?.type !== 'rfx:flush-risk' || !e.ports[0]) return;
      // An open profile has unsaved draft changes. Let the user save or cancel it first.
      const ok = !show && (!ready || await saveNow());
      e.ports[0].postMessage(ok === true);
    };
    window.addEventListener('message',flush);
    return ()=>window.removeEventListener('message',flush);
  },[ready,show,saveNow]);
  const matches = state.accounts.filter(a=>a.id.toUpperCase()===id.toUpperCase());
  if(!ready || !id || matches.length>1) return <p role="status">{storage.error || (matches.length>1 ? 'Account identity is ambiguous. Check Accounts.' : 'Waiting for the built-in journal…')}</p>;
  if(!matches.length) return <div className="col gap12" style={{padding:20}}>
    <b>Link this account to the built-in journal</b>
    <label>Starting balance <input type="number" className="input" min={0} value={initial} onChange={e=>setInitial(e.target.value)}/></label>
    <button className="btn white" disabled={!(Number(initial)>0 && Number.isFinite(Number(initial)))} onClick={()=>{
      addAccount({id,name:id,market:'Futures',phase:'Challenge',initial:Number(initial),broker:'RoninFlowX',autoSync:true});
      void saveNow();
    }}>Create linked journal account</button>
  </div>;
  const key=matches[0].id;
  const risk=tierOf(state,key);
  const rules=rulesFor(state,key);
  return <div className="col gap12" style={{height:'100vh',overflowY:'auto',padding:16}}>
    <div className="row gap8 wrap">
      <strong>Tier · {risk?.tier.name ?? 'Default'}</strong>
      <span>Tier DLL ${risk?.tier.dailyLL ?? '—'}</span>
      <span>{rules ? 'Enforced DLL $'+rules.dailyLoss : 'Account enforcement off'}</span>
      <div className="grow"/>
      <button className="btn white" onClick={()=>setShow(true)}>Edit tiers &amp; risk profiles</button>
    </div>
    <p className="muted">Enforcement changes save automatically. Leave the fixed daily loss limit empty to follow tiers. Stricter platform limits still apply.</p>
    {storage.error && <div role="alert" className="neg">{storage.error}</div>}
    <RiskEnforce initialAccount={key}/>
    <PlaybookSettings open={show} initialAccount={key} riskOnly initialTab="risk" onClose={()=>{setShow(false); void saveNow();}}/>
  </div>;
}
