import { useState } from 'react';
import { isOverdue, type AssistantItem } from '../lib/assistant';
import { REPEATS } from '../lib/dates';
import { toggleNoteLine } from '../lib/entries';
import type { SharedList } from '../lib/useAssistantItems';
import { Trash } from './Icons';
import { ItemForm } from './ItemForm';
import { NoteBody } from './NoteBody';
import { useToast } from './Toast';

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const lead = (m: number) => (m === 0 ? 'Notifies at the time' : `Notifies ${m % 1440 === 0 ? `${m / 1440} day` : m % 60 === 0 ? `${m / 60} hour` : `${m} minute`}${[1, 60, 1440].includes(m) ? '' : 's'} before`);

/** One reminder or shared note, which can be ticked off, edited and deleted in place. */
export function ItemRow({ item, list, onMoveToVault }: { item: AssistantItem; list: SharedList; onMoveToVault?: (item: AssistantItem) => Promise<void> }) {
  const { cloud, links, change } = list;
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const set = (c: Parameters<typeof cloud.updateAssistantItem>[1]) => change(() => cloud.updateAssistantItem(item.id, c));

  const remove = async () => {
    if (await set({ deleted_at: new Date().toISOString() })) toast.show('Moved to trash', { label: 'Undo', run: () => set({ deleted_at: null }) });
  };

  const tick = async () => {
    const before = item.due_at;
    if ((await set({ done: !item.done })) && item.repeat) toast.show('Done. It will come back on its next date.', { label: 'Undo', run: () => set({ due_at: before }) });
  };

  if (editing) {
    return (
      <div className="kv assistant-item">
        <ItemForm
          initial={item}
          links={links}
          onCancel={() => setEditing(false)}
          onSave={async ({ title, body, due_at, notify_minutes, assigned_link, repeat, time_zone }) => {
            const saved = await set({ title, body, due_at, notify_minutes, assigned_link, repeat, time_zone });
            if (saved) setEditing(false);
            return saved;
          }}
        />
      </div>
    );
  }

  const assistant = links.find((l) => l.id === item.assigned_link)?.name;
  const facts = [
    item.repeat && REPEATS[item.repeat],
    item.due_at && !item.done && item.notify_minutes !== null && !isOverdue(item) && lead(item.notify_minutes),
    assistant && `${assistant} reminds you`,
    item.changed_by && `Changed by ${item.changed_by}`,
  ].filter(Boolean);
  return (
    <div className="kv assistant-item">
      <div className="kv__row">
        {item.kind === 'reminder' ? (
          <label className={`check note__check assistant-item__title ${item.done ? 'done' : ''}`}>
            <input type="checkbox" checked={item.done} onChange={tick} />
            <span>{item.title}</span>
          </label>
        ) : <span className="assistant-item__title">{item.title}</span>}
        <button className="link" onClick={() => setEditing(true)}>Edit</button>
        <button className="icon-btn" aria-label={`Delete ${item.title}`} onClick={remove}><Trash /></button>
      </div>
      {item.body && <NoteBody notes={item.body} onToggle={(line) => set({ body: toggleNoteLine(item.body, line) })} />}
      {item.due_at && <div className={`small ${isOverdue(item) ? 'danger' : 'muted'}`}>{isOverdue(item) ? 'Overdue: ' : 'Due '}{when(item.due_at)}</div>}
      {facts.length > 0 && <div className="small muted">{facts.join(' · ')}</div>}
      {item.kind === 'note' && onMoveToVault && (
        <button className="link small" onClick={async () => { if (await change(() => onMoveToVault(item))) toast.show('Moved to your vault'); }}>Move to Vault</button>
      )}
    </div>
  );
}
