import { useState } from 'react';

interface Props {
  count: number;
  archived: boolean;
  onAll: () => void;
  onArchive: () => void;
  onFavorite: () => void;
  onTag: (tag: string) => void;
  onDelete: () => void;
  onDone: () => void;
}

/** What can be done with the ticked items. */
export function BulkBar({ count, archived, onAll, onArchive, onFavorite, onTag, onDelete, onDone }: Props) {
  const [tag, setTag] = useState<string | null>(null);
  return (
    <div className="bulk" role="toolbar" aria-label="Selected items">
      <span className="small muted">{count} selected</span>
      <button className="link" onClick={onAll}>Select all</button>
      <button className="link" disabled={!count} onClick={onFavorite}>Favorite</button>
      <button className="link" disabled={!count} onClick={() => setTag('')}>Tag</button>
      <button className="link" disabled={!count} onClick={onArchive}>{archived ? 'Unarchive' : 'Archive'}</button>
      <button className="link danger" disabled={!count} onClick={onDelete}>Delete</button>
      <button className="link" onClick={onDone}>Done</button>
      {tag !== null && (
        <form className="row-inline" onSubmit={(e) => { e.preventDefault(); if (tag.trim()) onTag(tag); setTag(null); }}>
          <input aria-label="Tag to add" value={tag} autoFocus onChange={(e) => setTag(e.target.value)} /><button className="btn btn--primary">Add tag</button>
        </form>
      )}
    </div>
  );
}
