import { groupByDate, openChecks, preview } from '../lib/notes';
import type { NoteEntry } from '../lib/types';
import { File, Photo } from './Icons';

interface Props {
  notes: NoteEntry[];
  /** Show date headings for this time. Null for a plain list. */
  by: 'updatedAt' | 'createdAt' | null;
  query: string;
  selectedId: string | null;
  showFolder: boolean;
  onOpen: (id: string) => void;
}

/** The notes list: pinned notes first, then by date, each with its first line. */
export function NoteList({ notes, by, query, selectedId, showFolder, onOpen }: Props) {
  const pinned = notes.filter((n) => n.favorite);
  const rest = notes.filter((n) => !n.favorite);
  const groups = [
    ...(pinned.length ? [{ label: 'Pinned', items: pinned }] : []),
    ...(by ? groupByDate(rest, (n) => n[by]) : rest.length ? [{ label: pinned.length ? 'Notes' : '', items: rest }] : []),
  ];
  return (
    <div className="trash">
      {groups.map((g) => (
        <section key={g.label}>
          {g.label && <h3 className="note-group">{g.label}</h3>}
          <ul className="items">
            {g.items.map((n) => {
              const todo = n.concealed ? 0 : openChecks(n);
              const time = new Date(by === 'createdAt' ? n.createdAt : n.updatedAt);
              return (
                <li key={n.id}>
                  <button className={`item ${selectedId === n.id ? 'active' : ''}`} onClick={() => onOpen(n.id)}>
                    <span className="item__text">
                      <span className="item__title">{n.title}</span>
                      <span className="item__sub">
                        {g.label === 'Today' ? time.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : time.toLocaleDateString(undefined, { dateStyle: 'short' })}{'  '}{preview(n, query) || 'No more text'}
                      </span>
                      {(todo > 0 || (showFolder && n.folder)) && (
                        <span className="item__sub small">{[showFolder && n.folder, todo > 0 && `${todo} to do`].filter(Boolean).join(' · ')}</span>
                      )}
                    </span>
                    {n.images.some((i) => !i.file) && <Photo className="muted" width={15} height={15} />}
                    {n.images.some((i) => i.file) && <File className="muted" width={15} height={15} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
