// The files you have imported, and taking any one of them back.
import { useState } from 'react';
import { useStore } from '../store/store';
import { Modal, ModalHead, Confirm, useToast } from './ui';
import { importsOf, undoPreview } from '../lib/undoImport';
import { fmtDateTime, wallClock } from '../lib/stats';

const s = (k) => (k === 1 ? '' : 's');
export default function ImportHistory({ open, onClose, onUndone }) {
  const { state, undoImport } = useStore();
  const toast = useToast();
  const [ask, setAsk] = useState(null);
  const list = open ? importsOf(state).map((x) => undoPreview(state, x.id)) : [];
  const later = ask ? list.findIndex((x) => x.id === ask.id) : 0;
  return (
    <>
      <Modal open={open && !ask} onClose={onClose} width={640}>
        <ModalHead title="Past imports" sub="Take back any file, not just the last one. The latest 20 are kept." onClose={onClose} />
        <div className="modal-body col" style={{ maxHeight: '60vh', overflow: 'auto' }}>
          {!list.length && <div className="muted">Nothing imported yet.</div>}
          {list.map((u) => (
            <div key={u.id} className="row gap12" style={{ padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="truncate" title={u.title}>{u.title}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>{fmtDateTime(wallClock(u.at))} · {u.remove || u.restore ? `undoing removes ${u.remove} trade${s(u.remove)}${u.restore ? ` and brings back ${u.restore}` : ''}` : 'nothing left to undo'}</div>
              </div>
              <button className="btn xs" data-edit disabled={!u.remove && !u.restore} onClick={() => setAsk(u)}>Undo</button>
            </div>
          ))}
        </div>
      </Modal>
      <Confirm open={!!ask} title="Undo this import?" confirmText="Undo import" onCancel={() => setAsk(null)}
        body={ask ? `${ask.remove} imported trade${s(ask.remove)} will be removed${ask.restore ? ` and ${ask.restore} replaced trade${s(ask.restore)} will return with their notes` : ''}.${later > 0 ? ' Trades that a later file also contains stay.' : ''}${ask.edited ? ` You have since added notes, tags or screenshots to ${ask.edited} of them, and those will be lost.` : ''}` : ''}
        onConfirm={() => { undoImport(ask.id); setAsk(null); onUndone?.(); toast('Import undone'); }} />
    </>
  );
}
