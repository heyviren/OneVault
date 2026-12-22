import { parseNoteLines } from './entries';

// A small Markdown reader for notes. It produces plain data that React renders as text, so nothing in a
// note can become live HTML.

export type Inline =
  | string
  | { kind: 'bold' | 'italic' | 'strike' | 'mark'; parts: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; text: string }
  | { kind: 'note'; id: string; text: string };

export interface ListRow {
  line: number;
  indent: number;
  text: string;
  /** Undefined for bullets and numbers. */
  checked?: boolean;
  /** "•" or "1." */
  marker?: string;
}

export type Block =
  | { kind: 'text' | 'quote'; line: number; text: string }
  | { kind: 'blank' | 'rule'; line: number }
  | { kind: 'code'; line: number; text: string }
  | { kind: 'list'; line: number; rows: ListRow[] }
  | { kind: 'table'; line: number; head: string[]; rows: string[][] }
  | { kind: 'section'; line: number; level: number; title: string; blocks: Block[] };

const INLINE =
  /(`[^`]+`)|\[([^\]]+)\]\((note:[\w:-]+|https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]*_~=])|\*\*(\S(?:.*?\S)?)\*\*|~~(\S(?:.*?\S)?)~~|==(\S(?:.*?\S)?)==|\*([^\s*](?:[^*]*[^\s*])?)\*|_([^\s_](?:[^_]*[^\s_])?)_/g;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  const pattern = new RegExp(INLINE);
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    const end = m.index + m[0].length;
    // Inside a word, * and _ are ordinary characters: snake_case_name, 2*3*4.
    if ((m[8] ?? m[9]) !== undefined && (/\w/.test(text[m.index - 1] ?? '') || /\w/.test(text[end] ?? ''))) {
      pattern.lastIndex = m.index + 1;
      continue;
    }
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1]) out.push({ kind: 'code', text: m[1].slice(1, -1) });
    else if (m[3]?.startsWith('note:')) out.push({ kind: 'note', id: m[3].slice(5), text: m[2] });
    else if (m[3]) out.push({ kind: 'link', href: m[3], text: m[2] });
    else if (m[4]) out.push({ kind: 'link', href: m[4], text: m[4] });
    else {
      const [kind, inner] = m[5] ? (['bold', m[5]] as const) : m[6] ? (['strike', m[6]] as const) : m[7] ? (['mark', m[7]] as const) : (['italic', m[8] ?? m[9]] as const);
      out.push({ kind, parts: parseInline(inner) });
    }
    at = end;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

const HEADING = /^(#{1,3}) +(.+)$/;
const RULE = /^(-{3,}|\*{3,}|_{3,})\s*$/;
const BULLET = /^(\s*)[-*•] +(.*)$/;
const NUMBER = /^(\s*)(\d{1,9})[.)] +(.*)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_LINE = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;
const cells = (line: string) => line.trim().slice(1, -1).split('|').map((c) => c.trim());
const depth = (space: string) => Math.min(4, Math.floor(space.replace(/\t/g, '  ').length / 2));

function listRow(line: string, i: number): ListRow | null {
  const [check] = parseNoteLines(line);
  if (check.checked !== undefined) return { line: i, indent: depth(/^\s*/.exec(line)![0]), text: check.text, checked: check.checked };
  const bullet = BULLET.exec(line);
  if (bullet) return { line: i, indent: depth(bullet[1]), text: bullet[2], marker: '•' };
  const number = NUMBER.exec(line);
  return number && { line: i, indent: depth(number[1]), text: number[3], marker: `${number[2]}.` };
}

/** Headings hold everything up to the next heading of the same or a higher level, so they can be folded. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.split('\n');
  const root: Block[] = [];
  const open: { level: number; blocks: Block[] }[] = [{ level: 0, blocks: root }];
  const add = (b: Block) => open.at(-1)!.blocks.push(b);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const heading = HEADING.exec(line);
    if (heading) {
      const level = heading[1].length;
      while (open.at(-1)!.level >= level) open.pop();
      const section = { kind: 'section' as const, line: i, level, title: heading[2], blocks: [] as Block[] };
      add(section);
      open.push(section);
    } else if (line.startsWith('```')) {
      const start = i;
      while (i + 1 < lines.length && !lines[i + 1].startsWith('```')) i++;
      add({ kind: 'code', line: start, text: lines.slice(start + 1, i + 1).join('\n') });
      i++; // the closing fence
    } else if (RULE.test(line)) add({ kind: 'rule', line: i });
    else if (TABLE_ROW.test(line) && TABLE_LINE.test(lines[i + 1] ?? '')) {
      const table = { kind: 'table' as const, line: i, head: cells(line), rows: [] as string[][] };
      i++;
      while (TABLE_ROW.test(lines[i + 1] ?? '')) table.rows.push(cells(lines[++i]));
      add(table);
    } else if (line.startsWith('>')) add({ kind: 'quote', line: i, text: line.replace(/^> ?/, '') });
    else if (!line.trim()) add({ kind: 'blank', line: i });
    else {
      const row = listRow(line, i);
      const last = open.at(-1)!.blocks.at(-1);
      if (!row) add({ kind: 'text', line: i, text: line });
      else if (last?.kind === 'list') last.rows.push(row);
      else add({ kind: 'list', line: i, rows: [row] });
    }
  }
  return root;
}

/** A line without its Markdown marks, for previews. */
export function plainText(text: string): string {
  const flat = (parts: Inline[]): string => parts.map((p) => (typeof p === 'string' ? p : 'parts' in p ? flat(p.parts) : p.text)).join('');
  return flat(parseInline(text.replace(/^\s*(#{1,3} +|> ?|[-*•] +(\[[ xX]\] ?)?|\d{1,9}[.)] +)/, '')));
}

/**
 * The answer to a sum that ends in "=", such as "120 + 45 * 2 =", or null. Only plain arithmetic counts,
 * so text such as a base64 key is left alone.
 */
export function sumOf(text: string): string | null {
  const m = /^([\d\s.,+\-*×/÷()]+)=\s*$/.exec(text.trim());
  if (!m || m[1].length > 200 || !/[\d)]\s*[+\-*×/÷]/.test(m[1])) return null;
  const tokens = m[1].replace(/(\d),(?=\d{2,3})/g, '$1').match(/\d+(?:\.\d+)?|\.\d+|[+\-*×/÷()]|\S/g) ?? [];
  let at = 0;
  const factor = (): number => {
    const t = tokens[at++];
    if (t === '-') return -factor();
    if (t === '(') {
      const v = sum();
      return tokens[at++] === ')' ? v : NaN;
    }
    return t === undefined ? NaN : Number(t);
  };
  const product = (): number => {
    let v = factor();
    while (/^[*×/÷]$/.test(tokens[at] ?? '')) v = /[*×]/.test(tokens[at++]) ? v * factor() : v / factor();
    return v;
  };
  const sum = (): number => {
    let v = product();
    while (/^[+-]$/.test(tokens[at] ?? '')) v = tokens[at++] === '+' ? v + product() : v - product();
    return v;
  };
  const answer = sum();
  return at === tokens.length && Number.isFinite(answer) ? Number(answer.toPrecision(12)).toLocaleString(undefined, { maximumFractionDigits: 6 }) : null;
}
