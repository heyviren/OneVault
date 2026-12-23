import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { copySecret } from '../lib/clipboard';
import { cents, categoryOf, isExpense, kindOf, money } from '../lib/expenses';
import { searchAll, type Found, type Place } from '../lib/search';
import type { Entry } from '../lib/types';
import type { AssistantItem } from '../lib/assistant';
import { Back, Calendar, Copy, Search, Spark } from './Icons';
import { showDay } from './PersonCard';
import { useToast } from './Toast';
import { typeIcon, typeLabel } from './typeMeta';

interface Props {
  initial?: string;
  entries: Entry[];
  items: AssistantItem[] | null;
  clipboardClearSeconds: number;
  subtitle: (e: Entry) => string;
  onOpenEntry: (e: Entry) => void;
  onOpenItem: (i: AssistantItem) => void;
  onOpenPlace: (p: Place) => void;
  onClose: () => void;
}

/** One search for the whole app. */
export function SearchDialog({ initial = '', entries, items, clipboardClearSeconds, subtitle, onOpenEntry, onOpenItem, onOpenPlace, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const toast = useToast();
  const [query, setQuery] = useState(initial);
  const deferred = useDeferredValue(query);
  const [more, setMore] = useState<string | null>(null);
  useEffect(() => dialog.current?.showModal(), []);

  const groups = useMemo(() => searchAll(deferred, entries, items, more ? 50 : 5), [deferred, entries, items, more]);
  const recent = useMemo(() => entries.filter((e) => !e.deletedAt && !e.archivedAt && !isExpense(e)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 6), [entries]);

  const open = (f: Found) => {
    onClose();
    if ('entry' in f) onOpenEntry(f.entry);
    else if ('item' in f) onOpenItem(f.item);
    else onOpenPlace(f.place);
  };
  const line = (f: Found): string => {
    if ('item' in f) return f.item.kind === 'note' ? 'Shared with assistants' : f.item.due_at ? `${f.item.done ? 'Done · ' : ''}${new Date(f.item.due_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : f.item.done ? 'Done' : 'Reminder';
    if ('place' in f) return '';
    const e = f.entry;
    const text = isExpense(e) ? `${kindOf(e) === 'expense' ? categoryOf(e) : typeLabel(e)} · ${showDay(e.fields.day)}` : subtitle(e) || typeLabel(e);
    return e.archivedAt ? `Archived · ${text}` : text;
  };
  const icon = (f: Found) => {
    const Icon = 'entry' in f ? typeIcon(f.entry) : 'item' in f ? (f.item.kind === 'note' ? Spark : Calendar) : Back;
    return <span className={`avatar avatar--${'entry' in f ? f.entry.type : 'record'}`}><Icon className={'place' in f ? 'find__arrow' : undefined} /></span>;
  };
  const row = (f: Found) => (
    <li key={f.key} className="find__row">
      <button className="item" data-found onClick={() => open(f)}>
        {icon(f)}
        <span className="item__text"><span className="item__title">{f.title}</span>{line(f) && <span className="item__sub">{line(f)}</span>}</span>
        {'entry' in f && isExpense(f.entry) && <span className="money__amount">{money(cents(f.entry), f.entry.fields.currency)}</span>}
      </button>
      {'entry' in f && f.entry.type === 'login' && f.entry.password && (
        <button className="icon-btn" aria-label={`Copy password for ${f.title}`} onClick={() => copySecret((f.entry as { password: string }).password, clipboardClearSeconds).then(() => { onClose(); toast.show('Password copied'); }, () => { onClose(); toast.show('Clipboard access was blocked'); })}><Copy /></button>
      )}
    </li>
  );

  // Arrow keys walk through the results, and Enter in the box opens the first one.
  const onKeyDown = (ev: React.KeyboardEvent) => {
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
    const all = [...dialog.current!.querySelectorAll<HTMLElement>('input, [data-found]')];
    const at = all.indexOf(document.activeElement as HTMLElement);
    ev.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, at + (ev.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  };

  const shown = more ? groups.filter((g) => g.name === more) : groups;
  return (
    <dialog ref={dialog} className="find" aria-label="Search everything" onClose={onClose} onKeyDown={onKeyDown} onClick={(ev) => { if (ev.target === dialog.current) dialog.current?.close(); }}>
      <form className="find__bar" onSubmit={(ev) => { ev.preventDefault(); const [first] = searchAll(query, entries, items)[0]?.found ?? []; if (first) open(first); }}>
        <div className="search"><Search /><input aria-label="Search everything" placeholder="Search everything" type="text" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setMore(null); }} /></div>
        <button type="button" className="btn btn--ghost" onClick={() => dialog.current?.close()}>Cancel</button>
      </form>
      <div className="find__results">
        {!deferred.trim() ? (
          recent.length > 0 ? <section><h3>Recently changed</h3><ul className="people">{recent.map((entry) => row({ key: entry.id, title: entry.title, entry }))}</ul></section>
            : <p className="muted">Find passwords, notes, people, reminders, expenses and settings.</p>
        ) : shown.length ? shown.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <div className="health__row"><h3>{g.name}</h3>{!more && g.total > g.found.length && <button className="link small" onClick={() => setMore(g.name)}>Show {g.total > 50 ? 'more' : `all ${g.total}`}</button>}{more && <button className="link small" onClick={() => setMore(null)}>Back to all</button>}</div>
            <ul className="people">{g.found.map(row)}</ul>
          </section>
        )) : <p className="muted">Nothing found for “{deferred.trim()}”.</p>}
      </div>
    </dialog>
  );
}
