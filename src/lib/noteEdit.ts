import { parseNoteLines, toggleNoteLine } from './entries';

/** Replace start..end with `insert`, then select from..to. */
export interface Edit {
  start: number;
  end: number;
  insert: string;
  from: number;
  to: number;
}

export const applyEdit = (text: string, e: Edit) => text.slice(0, e.start) + e.insert + text.slice(e.end);

/** Put `mark` on both sides of the selection, or take it away if it is already there. */
export function wrap(text: string, start: number, end: number, mark: string): Edit {
  const chosen = text.slice(start, end);
  const n = mark.length;
  if (start >= n && text.slice(start - n, start) === mark && text.slice(end, end + n) === mark) {
    return { start: start - n, end: end + n, insert: chosen, from: start - n, to: end - n };
  }
  return { start, end, insert: mark + chosen + mark, from: start + n, to: end + n };
}

export type LineStyle = 'heading' | 'check' | 'bullet' | 'number' | 'quote';
const LINE_MARK = /^(\s*)(#{1,3} +|> ?|[-*•] +\[[ xX]\] ?|[-*•] +|\d{1,9}[.)] +)?/;
const IS: Record<LineStyle, RegExp> = { heading: /^#/, check: /^[-*•] +\[/, bullet: /^[-*•] +(?!\[)/, number: /^\d/, quote: /^>/ };

/** Turn the selected lines into a heading, list or quote, or back into plain text. Headings go from big to small first. */
export function styleLines(text: string, start: number, end: number, style: LineStyle): Edit {
  const first = text.lastIndexOf('\n', start - 1) + 1;
  const stop = text.indexOf('\n', end);
  const last = stop < 0 ? text.length : stop;
  const lines = text.slice(first, last).split('\n');
  const marks = lines.map((l) => LINE_MARK.exec(l)!);
  const already = marks.every((m) => IS[style].test(m[2] ?? ''));
  const size = already && style === 'heading' ? marks[0][2].trim().length + 1 : 1;
  const next = (i: number) => {
    if (style === 'heading') return size > 3 ? '' : `${'#'.repeat(size)} `;
    if (already) return '';
    return { check: '- [ ] ', bullet: '- ', number: `${i + 1}. `, quote: '> ' }[style];
  };
  const insert = lines.map((l, i) => marks[i][1] + next(i) + l.slice(marks[i][0].length)).join('\n');
  const shift = insert.length - (last - first);
  return start === end
    ? { start: first, end: last, insert, from: Math.max(first, start + shift), to: Math.max(first, start + shift) }
    : { start: first, end: last, insert, from: first, to: first + insert.length };
}

/** What Enter does in a list: start the next item, or end the list on an empty one. Null means a normal new line. */
export function continueList(text: string, at: number): Edit | null {
  const first = text.lastIndexOf('\n', at - 1) + 1;
  const line = text.slice(first, at);
  const m = LINE_MARK.exec(line)!;
  const mark = m[2];
  if (!mark || mark.startsWith('#')) return null;
  if (!line.slice(m[0].length).trim()) return { start: first, end: at, insert: '', from: first, to: first };
  const n = /^\d+/.exec(mark);
  const next = n ? mark.replace(n[0], String(Number(n[0]) + 1)) : mark.replace(/\[[xX]\]/, '[ ]');
  const insert = `\n${m[1]}${next}`;
  return { start: at, end: at, insert, from: at + insert.length, to: at + insert.length };
}

/** Insert something that needs its own lines, such as a table. */
export function insertBlock(text: string, at: number, block: string): Edit {
  const before = at > 0 && text[at - 1] !== '\n' ? '\n' : '';
  const insert = `${before}${block}${text[at] === '\n' ? '' : '\n'}`;
  return { start: at, end: at, insert, from: at + insert.length, to: at + insert.length };
}

export const NEW_TABLE = '| Item | Details |\n| --- | --- |\n|  |  |\n|  |  |';

const isTicked = (line: string) => parseNoteLines(line)[0].checked === true;
const isCheck = (line: string) => parseNoteLines(line)[0].checked !== undefined;

/** Within each checklist, move finished items below the others. */
export function tickedToBottom(text: string): string {
  const out: string[] = [];
  let done: string[] = [];
  for (const line of text.split('\n')) {
    if (!isCheck(line)) out.push(...done.splice(0));
    if (isTicked(line)) done.push(line);
    else out.push(line);
  }
  return [...out, ...done].join('\n');
}

export const untickAll = (text: string) => text.split('\n').map((l) => (isTicked(l) ? toggleNoteLine(l, 0) : l)).join('\n');
export const removeTicked = (text: string) => text.split('\n').filter((l) => !isTicked(l)).join('\n');
