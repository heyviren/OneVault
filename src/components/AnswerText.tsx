import { Fragment, useMemo, type ReactNode } from 'react';
import { parseInline, parseMarkdown, type Block, type Inline } from '../lib/markdown';

/** Links stay plain text: text from an AI should not be able to send the user, or anything it has read, elsewhere. */
const inline = (parts: Inline[]): ReactNode => parts.map((p, i) => {
  if (typeof p === 'string') return <Fragment key={i}>{p}</Fragment>;
  if (p.kind === 'code') return <code key={i}>{p.text}</code>;
  if (p.kind === 'link') return <Fragment key={i}>{p.text === p.href ? p.href : `${p.text} (${p.href})`}</Fragment>;
  if (p.kind === 'note') return <Fragment key={i}>{p.text}</Fragment>;
  return p.kind === 'italic' ? <em key={i}>{inline(p.parts)}</em> : <strong key={i}>{inline(p.parts)}</strong>;
});
const line = (text: string) => inline(parseInline(text));

function show(b: Block): ReactNode {
  switch (b.kind) {
    case 'blank': return null;
    case 'rule': return <hr key={b.line} />;
    case 'code': return <pre key={b.line}>{b.text}</pre>;
    case 'list': return <ul key={b.line}>{b.rows.map((r) => <li key={r.line} style={{ marginLeft: r.indent * 16 }}><span>{r.checked === undefined ? r.marker : r.checked ? '☑' : '☐'}</span><span>{line(r.text)}</span></li>)}</ul>;
    case 'table': return <div key={b.line} className="answer__table"><table><thead><tr>{b.head.map((c, i) => <th key={i}>{line(c)}</th>)}</tr></thead><tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{line(c)}</td>)}</tr>)}</tbody></table></div>;
    case 'section': return <Fragment key={b.line}><p><strong>{line(b.title)}</strong></p>{b.blocks.map(show)}</Fragment>;
    default: return <p key={b.line}>{line(b.text)}</p>;
  }
}

export function AnswerText({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className="answer">{blocks.map(show)}</div>;
}
