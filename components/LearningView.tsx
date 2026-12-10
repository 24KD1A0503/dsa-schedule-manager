'use client';
import { useState } from 'react';
import type { Task, TaskMeta } from '@/lib/types';

const safeUrl = (u?: string) => { try { const x = new URL(u || ''); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } };

export default function LearningView({ task, dayLabel, done, doneOn, today, onBackdate, meta, onMeta, onToggle, onClose }: {
  task: Task; dayLabel: string; done: boolean; doneOn?: string; today: string; onBackdate: (date: string) => void; meta: TaskMeta;
  onMeta: (m: TaskMeta) => void; onToggle: () => void; onClose: () => void;
}) {
  const [link, setLink] = useState(meta.resourceUrl || '');
  const [err, setErr] = useState('');
  const url = safeUrl(meta.resourceUrl);
  const save = () => {
    if (!link.trim()) { onMeta({ ...meta, resourceUrl: undefined }); return; }
    const u = safeUrl(link.trim()); if (!u) { setErr('Enter a valid http(s) link'); return; }
    setErr(''); onMeta({ ...meta, resourceUrl: u });
  };
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={task.title} onClick={onClose}>
      <div className="card lv" onClick={(e) => e.stopPropagation()}>
        <div className="l stack">
          <div className="meta"><span className="badge">{task.type}</span><span>{dayLabel}</span><span className="num">{task.est} min</span></div>
          <h2 style={{ margin: 0 }}>{task.title}</h2>
          {url ? (
            <>
              <iframe className="frame" src={url} title={task.title} sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />
              <p className="meta">If the page above stays blank, the site blocks embedding.{' '}
                <a href={url} target="_blank" rel="noopener noreferrer">Open resource ↗</a></p>
            </>
          ) : (
            <div className="empty"><b style={{ color: 'var(--tx)' }}>Content link unavailable in roadmap data</b>
              <p>The roadmap JSON has no video or notes URLs. Add your own link (e.g. the Planly page for this topic) below.</p></div>
          )}
          <div>
            <label className="meta" htmlFor="rl">Personal resource link</label>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <input id="rl" className="f" placeholder="https://…" value={link} onChange={(e) => setLink(e.target.value)} />
              <button className="btn" onClick={save}>Save</button>
            </div>
            {err && <div className="meta" style={{ color: 'var(--bad)' }}>{err}</div>}
          </div>
        </div>
        <div className="stack">
          <div style={{ display: 'flex', gap: 8 }}>
            <button className={'btn ' + (done ? '' : 'p')} onClick={onToggle}>{done ? '✓ Completed — undo' : 'Mark complete'}</button>
            <button className={'btn'} onClick={() => onMeta({ ...meta, starred: !meta.starred })}>{meta.starred ? '★ Revision' : '☆ Mark for revision'}</button>
            <button className="btn" style={{ marginLeft: 'auto' }} onClick={onClose} aria-label="Close">✕</button>
          </div>
          {done && doneOn && (
            <div className="meta">Completed on{' '}
              <input type="date" className="f" style={{ width: 'auto', display: 'inline-block', padding: '4px 8px' }} value={doneOn} max={today}
                onChange={(e) => e.target.value && e.target.value <= today && onBackdate(e.target.value)} aria-label="Completion date" />
              {' '}— change it if you forgot to tick it that day.</div>)}
          <label className="meta" htmlFor="nt">Notes</label>
          <textarea id="nt" className="f" placeholder="Your notes, approach, edge cases…" value={meta.note || ''} onChange={(e) => onMeta({ ...meta, note: e.target.value })} />
        </div>
      </div>
    </div>
  );
}
