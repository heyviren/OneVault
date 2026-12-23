import { useState } from 'react';
import type { AssistantItem } from '../lib/assistant';
import { deleteForever, TRASH_DAYS } from '../lib/entries';
import { cents, isExpense, money } from '../lib/expenses';
import type { Entry, VaultData } from '../lib/types';
import type { SharedList } from '../lib/useAssistantItems';
import { Spark } from './Icons';
import { useToast } from './Toast';
import { typeIcon, typeLabel } from './typeMeta';

interface Props {
  data: VaultData;
  entries: Entry[];
  shared: AssistantItem[];
  list: SharedList;
  onChange: (d: VaultData) => void;
  onOpen: (id: string) => void;
}

const left = (deletedAt: number) => {
  const days = Math.max(0, Math.ceil(TRASH_DAYS - (Date.now() - deletedAt) / 86_400_000));
  return days === 0 ? 'Deleted for good today' : `${days} day${days === 1 ? '' : 's'} left`;
};

/** Everything deleted in the last 30 days: vault items, reminders and shared notes. */
export function TrashList({ data, entries, shared, list, onChange, onOpen }: Props) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<string | null>(null); // an id, or 'all'
  const { cloud, change } = list;

  const restore = async (vaultIds: string[], sharedIds: string[]) => {
    const ids = new Set(vaultIds);
    if (ids.size) onChange({ ...data, entries: data.entries.map((e) => (ids.has(e.id) ? { ...e, deletedAt: undefined, updatedAt: Date.now() } : e)) });
    const done = !sharedIds.length || (await change(() => cloud.restoreAssistantItems(sharedIds)));
    if (done) toast.show(ids.size + sharedIds.length > 1 ? 'All restored' : 'Restored');
  };
  const erase = async (vaultIds: string[], sharedIds: string[]) => {
    setConfirm(null);
    if (vaultIds.length) onChange(deleteForever(data, vaultIds));
    const done = !sharedIds.length || (await change(() => cloud.eraseAssistantItems(sharedIds)));
    if (done) toast.show('Deleted for good');
  };

  const row = (id: string, title: string, sub: string, Icon: typeof Spark, tone: string, isShared: boolean) => {
    const at: [string[], string[]] = isShared ? [[], [id]] : [[id], []];
    const text = (
      <>
        <span className={`avatar avatar--${tone}`}><Icon /></span>
        <span className="item__text"><span className="item__title">{title}</span><span className="item__sub">{sub}</span></span>
      </>
    );
    return (
      <li key={id} className="trash__row">
        {isShared ? <div className="item item--still">{text}</div> : <button className="item" onClick={() => onOpen(id)}>{text}</button>}
        {confirm === id ? (
          <span className="confirm">
            <button className="link danger" onClick={() => erase(...at)}>Delete</button>
            <button className="link" onClick={() => setConfirm(null)}>Cancel</button>
          </span>
        ) : (
          <span className="confirm">
            <button className="link" aria-label={`Restore ${title}`} onClick={() => restore(...at)}>Restore</button>
            <button className="link danger" aria-label={`Delete ${title} forever`} onClick={() => setConfirm(id)}>Delete forever</button>
          </span>
        )}
      </li>
    );
  };

  const all: [string[], string[]] = [entries.map((e) => e.id), shared.map((i) => i.id)];
  if (entries.length + shared.length === 0) return <div className="empty"><p className="muted">The trash is empty.</p></div>;
  return (
    <div className="trash">
      <div className="trash__bar">
        {confirm === 'all' ? (
          <span className="confirm">
            Delete all {entries.length + shared.length} for good?
            <button className="link danger" onClick={() => erase(...all)}>Delete</button>
            <button className="link" onClick={() => setConfirm(null)}>Cancel</button>
          </span>
        ) : (
          <>
            <button className="link" onClick={() => restore(...all)}>Restore all</button>
            <button className="link danger" onClick={() => setConfirm('all')}>Empty trash</button>
          </>
        )}
      </div>
      {list.error && <p className="error trash__bar" role="alert">{list.error}</p>}
      <ul className="items">
        {entries.map((e) => row(e.id, e.title, `${(isExpense(e) ? `Expense of ${money(cents(e), e.fields.currency)}` : typeLabel(e))} · ${left(e.deletedAt!)}`, typeIcon(e), e.type, false))}
        {shared.map((i) => row(i.id, i.title, `${i.kind === 'note' ? 'Shared note' : 'Reminder'}${i.changed_by ? ` · by ${i.changed_by}` : ''} · ${left(Date.parse(i.deleted_at!))}`, Spark, 'login', true))}
      </ul>
      <p className="small muted trash__bar">Items deleted for good from the vault can still be in your automatic backups for up to 30 days. Those are encrypted too.</p>
    </div>
  );
}
