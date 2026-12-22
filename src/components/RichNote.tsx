import { Fragment, useMemo, type ReactNode } from 'react';
import { parseInline, parseMarkdown, sumOf, type Block, type Inline } from '../lib/markdown';

interface Props {
  notes: string;
  onToggle?: (line: number) => void;
  /** The current title of a linked note, or undefined when it is gone. */
  noteTitle?: (id: string) => string | undefined;
  onOpenNote?: (id: string) => void;
}

/** A formatted note: headings that fold, lists, tables, links to other notes. */
export function RichNote({ notes, onToggle, noteTitle, onOpenNote }: Props) {
  const blocks = useMemo(() => parseMarkdown(notes), [notes]);

  const inline = (parts: Inline[]): ReactNode =>
    parts.map((p, i) => {
      if (typeof p === 'string') return <Fragment key={i}>{p}</Fragment>;
      switch (p.kind) {
        case 'bold': return <strong key={i}>{inline(p.parts)}</strong>;
        case 'italic': return <em key={i}>{inline(p.parts)}</em>;
        case 'strike': return <s key={i}>{inline(p.parts)}</s>;
        case 'mark': return <mark key={i}>{inline(p.parts)}</mark>;
        case 'code': return <code key={i}>{p.text}</code>;
        case 'link': return <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>;
        case 'note': {
          const title = noteTitle?.(p.id);
          return title && onOpenNote
            ? <button key={i} type="button" className="link note-link" onClick={() => onOpenNote(p.id)}>{title}</button>
            : <span key={i} className="muted">{p.text}</span>;
        }
      }
    });
  const line = (text: string) => {
    const answer = sumOf(text);
    return <>{inline(parseInline(text))}{answer !== null && <strong className="rich__answer"> {answer}</strong>}</>;
  };

  const block = (b: Block): ReactNode => {
    switch (b.kind) {
      case 'blank': return <div key={b.line} className="rich__blank" />;
      case 'rule': return <hr key={b.line} />;
      case 'code': return <pre key={b.line}><code>{b.text}</code></pre>;
      case 'quote': return <blockquote key={b.line}>{line(b.text)}</blockquote>;
      case 'text': return <p key={b.line}>{line(b.text)}</p>;
      case 'list':
        return (
          <ul key={b.line} className="rich__list">
            {b.rows.map((r) => (
              <li key={r.line} data-indent={r.indent}>
                {r.checked === undefined ? (
                  <><span className="rich__marker">{r.marker}</span><span>{line(r.text)}</span></>
                ) : (
                  <label className={`check note__check ${r.checked ? 'done' : ''}`}>
                    <input type="checkbox" checked={r.checked} disabled={!onToggle} onChange={() => onToggle?.(r.line)} />
                    <span>{line(r.text)}</span>
                  </label>
                )}
              </li>
            ))}
          </ul>
        );
      case 'table':
        return (
          <div key={b.line} className="rich__table">
            <table>
              <thead><tr>{b.head.map((c, i) => <th key={i}>{line(c)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, i) => <tr key={i}>{b.head.map((_, j) => <td key={j}>{line(r[j] ?? '')}</td>)}</tr>)}</tbody>
            </table>
          </div>
        );
      case 'section': {
        const Heading = `h${b.level + 2}` as 'h3' | 'h4' | 'h5';
        return (
          <details key={b.line} open className={`rich__section rich__section--${b.level}`}>
            <summary><Heading>{inline(parseInline(b.title))}</Heading></summary>
            {b.blocks.map(block)}
          </details>
        );
      }
    }
  };

  return <div className="rich">{blocks.map(block)}</div>;
}
