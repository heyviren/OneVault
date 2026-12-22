import { Fragment } from 'react';
import { parseNoteLines } from '../lib/entries';

const URL_PATTERN = /(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])/g;

const linkify = (text: string) =>
  text.split(URL_PATTERN).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a> : <Fragment key={i}>{part}</Fragment>,
  );

/**
 * Note text with working checklists ("- [ ] item") and links. Everything else is shown exactly as
 * typed, because notes often hold secrets that formatting would alter.
 */
export function NoteBody({ notes, onToggle }: { notes: string; onToggle?: (line: number) => void }) {
  return (
    <div className="kv__value notes">
      {parseNoteLines(notes).map((line, i) =>
        line.checked === undefined ? (
          <Fragment key={i}>{linkify(line.text)}{'\n'}</Fragment>
        ) : (
          <label key={i} className={`check note__check ${line.checked ? 'done' : ''}`}>
            <input type="checkbox" checked={line.checked} disabled={!onToggle} onChange={() => onToggle?.(i)} />
            <span>{linkify(line.text)}</span>
          </label>
        ),
      )}
    </div>
  );
}
