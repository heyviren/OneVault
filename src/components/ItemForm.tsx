import { useState, type FormEvent } from 'react';
import type { AssistantLink, ItemDraft } from '../lib/assistant';
import { dayKey, timeKey, toIso } from '../lib/calendar';
import { REPEATS } from '../lib/dates';
import { Plus } from './Icons';

export const blankItem = (day = '', time = ''): ItemDraft => ({ kind: 'reminder', title: '', body: '', due_at: toIso(day, time), notify_minutes: 0, assigned_link: null, repeat: null });

/** The next full hour, so a reminder added today is not already late. */
export const nextHour = () => {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0);
  return timeKey(d);
};

const NOTIFY: [number, string][] = [[0, 'At the time'], [10, '10 minutes before'], [60, '1 hour before'], [1440, '1 day before']];

interface Props {
  initial: ItemDraft;
  isNew?: boolean;
  /** Offer notes as well as reminders. */
  allowNote?: boolean;
  links: AssistantLink[];
  onSave: (d: ItemDraft) => Promise<boolean>;
  onCancel?: () => void;
}

export function ItemForm({ initial, isNew = false, allowNote = false, links, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState(initial);
  const [day, setDay] = useState(() => (initial.due_at ? dayKey(new Date(initial.due_at)) : ''));
  const [time, setTime] = useState(() => (initial.due_at ? timeKey(new Date(initial.due_at)) : ''));
  const [busy, setBusy] = useState(false);
  const reminder = draft.kind === 'reminder';
  const assistant = links.find((l) => l.id === draft.assigned_link)?.name;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    setBusy(true);
    const repeat = reminder && day ? draft.repeat : null;
    const saved = await onSave({ ...draft, repeat, time_zone: repeat && Intl.DateTimeFormat().resolvedOptions().timeZone, title: draft.title.trim(), due_at: reminder ? toIso(day, time) : null, assigned_link: reminder ? draft.assigned_link : null });
    if (saved && isNew) setDraft({ ...draft, title: '', body: '' });
    setBusy(false);
  };

  return (
    <form className="stack" onSubmit={submit}>
      {allowNote && (
        <div className="segments">
          {(['reminder', 'note'] as const).map((k) => (
            <button key={k} type="button" className={draft.kind === k ? 'active' : ''} aria-pressed={draft.kind === k} onClick={() => setDraft({ ...draft, kind: k })}>
              {k === 'note' ? 'Shared note' : 'Reminder'}
            </button>
          ))}
        </div>
      )}
      <label className="field"><span>Title</span><input value={draft.title} maxLength={200} required onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      {reminder && (
        <>
          <div className="row">
            <label className="field"><span>Date</span><input type="date" value={day} onChange={(e) => setDay(e.target.value)} /></label>
            <label className="field"><span>Time</span><input type="time" value={time} disabled={!day} onChange={(e) => setTime(e.target.value)} /></label>
          </div>
          <label className="field"><span>Repeat</span>
            <select value={draft.repeat ?? ''} disabled={!day} onChange={(e) => setDraft({ ...draft, repeat: (e.target.value || null) as ItemDraft['repeat'] })}>
              <option value="">Never</option>
              {Object.entries(REPEATS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          <label className="field"><span>Notification</span>
            <select value={draft.notify_minutes ?? ''} disabled={!day} onChange={(e) => setDraft({ ...draft, notify_minutes: e.target.value === '' ? null : Number(e.target.value) })}>
              <option value="">None</option>
              {NOTIFY.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
              {draft.notify_minutes !== null && !NOTIFY.some(([m]) => m === draft.notify_minutes) && <option value={draft.notify_minutes}>{draft.notify_minutes} minutes before</option>}
            </select>
          </label>
          <label className="field"><span>Assistant</span>
            <select value={draft.assigned_link ?? ''} onChange={(e) => setDraft({ ...draft, assigned_link: e.target.value || null })}>
              <option value="">None</option>
              {links.map((l) => <option key={l.id} value={l.id}>{l.name}{links.filter((x) => x.name === l.name).length > 1 ? ` (added ${new Date(l.created_at).toLocaleDateString()})` : ''}</option>)}
            </select>
          </label>
          {links.length === 0 && <p className="small muted">Connect Claude or ChatGPT on the Assistant page to choose one here.</p>}
          {assistant && <p className="small muted">{assistant} brings this up when you talk to it, or in a scheduled task you set up there. It can't message you first.</p>}
        </>
      )}
      <label className="field"><span>Details</span><textarea value={draft.body} maxLength={20_000} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
      <div className="row-inline">
        <button className="btn btn--primary" disabled={busy}>{isNew ? <><Plus /> Add</> : 'Save'}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
