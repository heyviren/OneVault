import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { copySecret } from '../lib/clipboard';
import type { Cloud } from '../lib/cloud';
import { downloadText } from '../lib/download';
import { toggleNoteLine } from '../lib/entries';
import { addFile, addImage, MAX_IMAGES } from '../lib/images';
import { applyEdit, continueList, insertBlock, NEW_TABLE, removeTicked, styleLines, tickedToBottom, untickAll, wrap, type Edit } from '../lib/noteEdit';
import { editNote, keepVersion, linksTo, TEMPLATES, type NoteText } from '../lib/notes';
import type { ImageRef, NoteEntry, NoteVersion } from '../lib/types';
import { Back, Bullets, Checklist, Copy, Dots, Eye, File as FileIcon, Folder, Link, Pen, Photo, Share, Star, Table, Tag, Trash } from './Icons';
import { Field } from './Field';
import { Images } from './Images';
import { NoteBody } from './NoteBody';
import { RichNote } from './RichNote';
import { ShareDialog } from './ShareDialog';
import { Sketch } from './Sketch';
import { useToast } from './Toast';

interface Props {
  cloud: Cloud;
  note: NoteEntry;
  isNew: boolean;
  /** Every note that can be linked to. */
  notes: NoteEntry[];
  folders: string[];
  clipboardClearSeconds: number;
  /** Change the note as it is in the vault right now. `typing` changes are saved to the server less often. */
  onWrite: (change: (n: NoteEntry) => NoteEntry, options?: { typing?: boolean; leaving?: boolean }) => void;
  onEditDetails: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onOpenNote: (id: string) => void;
  onBack: () => void;
}

const fmtDate = (t: number) => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const stamp = (n: NoteEntry, change: Partial<NoteEntry>): NoteEntry => ({ ...n, ...change, updatedAt: Math.max(Date.now(), n.updatedAt + 1) });

export function NotePage({ cloud, note, isNew, notes, folders, clipboardClearSeconds, onWrite, onEditDetails, onDelete, onDuplicate, onArchive, onOpenNote, onBack }: Props) {
  const toast = useToast();
  const [editing, setEditing] = useState(isNew);
  const [text, setText] = useState<NoteText>({ title: note.title, notes: note.notes });
  const [revealed, setRevealed] = useState(false);
  const [panel, setPanel] = useState<'' | 'menu' | 'share' | 'sketch' | 'history' | 'folder' | 'link'>('');
  const [folder, setFolder] = useState(note.folder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  const photos = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);

  // --- saving what is typed

  const textRef = useRef(text);
  const base = useRef(text); // the text as last saved, to notice changes made elsewhere
  const firstSave = useRef(true);
  const timer = useRef<number>(undefined);
  const save = (options?: { typing?: boolean; leaving?: boolean }) => {
    window.clearTimeout(timer.current);
    const typed = textRef.current;
    const from = base.current;
    if ((typed.title === from.title && typed.notes === from.notes) || (!typed.title.trim() && !typed.notes.trim() && !from.notes)) return;
    const first = firstSave.current;
    onWrite((n) => editNote(n, typed, from, first), options);
    base.current = typed;
    firstSave.current = false;
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    // Runs before the app's own handlers, which then send the vault to the server.
    const now = () => saveRef.current();
    document.addEventListener('visibilitychange', now, true);
    window.addEventListener('beforeunload', now, true);
    return () => {
      document.removeEventListener('visibilitychange', now, true);
      window.removeEventListener('beforeunload', now, true);
      saveRef.current({ leaving: true });
    };
  }, []);

  const type = (change: Partial<NoteText>) => {
    textRef.current = { ...textRef.current, ...change };
    setText(textRef.current);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => saveRef.current({ typing: true }), 800);
  };
  const startEditing = () => {
    textRef.current = base.current = { title: note.title, notes: note.notes };
    firstSave.current = true;
    setText(textRef.current);
    setRevealed(true);
    setEditing(true);
  };
  const stopEditing = () => {
    save();
    setEditing(false);
  };

  // --- the text box

  useLayoutEffect(() => {
    const box = area.current;
    if (!editing || !box) return;
    const page = box.closest('.detail');
    const scroll = page?.scrollTop ?? 0;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + 2}px`;
    if (page) page.scrollTop = scroll;
  }, [text.notes, editing]);

  const edit = (make: (value: string, start: number, end: number) => Edit) => {
    const box = area.current;
    if (!box) return;
    const e = make(box.value, box.selectionStart, box.selectionEnd);
    const result = applyEdit(box.value, e);
    box.focus();
    box.setSelectionRange(e.start, e.end);
    // Unlike setting the value, this keeps the browser's own undo working.
    const done = e.insert ? document.execCommand('insertText', false, e.insert) : e.start === e.end || document.execCommand('delete');
    if (!done) type({ notes: result });
    box.setSelectionRange(e.from, e.to);
    // On a slow device something may have been typed by then, and the cursor must stay after it.
    requestAnimationFrame(() => { if (box.value === result) box.setSelectionRange(e.from, e.to); });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const box = e.currentTarget;
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && box.selectionStart === box.selectionEnd) {
      const next = continueList(box.value, box.selectionStart);
      if (!next) return;
      e.preventDefault();
      edit(() => next);
    } else if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'b' || e.key === 'i')) {
      e.preventDefault();
      edit((v, a, b) => wrap(v, a, b, e.key === 'b' ? '**' : '*'));
    } else if (e.key === 'Escape') stopEditing();
  };

  // --- photos, files and sketches

  const attach = async (list: File[], add: (cloud: Cloud, file: File) => Promise<ImageRef>) => {
    if (!list.length) return;
    setError('');
    save();
    if (note.images.length + list.length > MAX_IMAGES) return setError(`A note can hold up to ${MAX_IMAGES} photos and files.`);
    setBusy(true);
    try {
      for (const f of list) {
        const ref = await add(cloud, f);
        onWrite((n) => stamp(n, { title: n.title || 'Untitled', images: [...n.images, ref] }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That could not be added.');
    } finally {
      setBusy(false);
    }
  };
  const onPaste = (e: ClipboardEvent) => {
    const pictures = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!pictures.length) return;
    e.preventDefault();
    attach(pictures, addImage);
  };

  // --- menu actions

  const change = (c: Partial<NoteEntry>) => onWrite((n) => stamp(n, c));
  const toggle = (line: number) => onWrite((n) => stamp(n, { notes: toggleNoteLine(n.notes, line) }));
  /** For changes to the text made while reading. The old text stays in the history. */
  const rewrite = (fn: (notes: string) => string) =>
    onWrite((n) => {
      const next = fn(n.notes);
      return next === n.notes ? n : stamp(n, { notes: next, versions: keepVersion(n, Date.now()) });
    });
  const restore = (v: NoteVersion) => {
    onWrite((n) => stamp(n, { title: v.title, notes: v.notes, versions: keepVersion(n, Date.now()) }));
    setPanel('');
    toast.show('Earlier version restored');
  };
  const copy = async () => {
    try {
      await copySecret(note.notes, note.concealed ? clipboardClearSeconds : 0);
      toast.show('Note copied');
    } catch {
      toast.show('Clipboard access was blocked');
    }
  };
  const fileName = note.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'Note';
  const menu = (label: string, run: () => void, danger = false) => (
    <button role="menuitem" className={danger ? 'danger' : ''} onClick={() => { setPanel(''); run(); }}>{label}</button>
  );
  const tool = (label: string, run: () => void, face: ReactNode) => (
    // Keep the text box focused, so the keyboard stays open and the selection is not lost.
    <button type="button" className="icon-btn" aria-label={label} title={label} onMouseDown={(e) => e.preventDefault()} onClick={run}>{face}</button>
  );

  const hidden = note.concealed && !revealed;
  const checks = /^\s*[-*] \[[ xX]\]/m.test(note.notes);
  const backlinks = linksTo(notes, note.id);
  const titleOf = (id: string) => notes.find((n) => n.id === id)?.title;
  const words = (editing ? text.notes : note.notes).split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

  return (
    <article className="entry note-page" onPaste={editing ? onPaste : undefined}>
      <header className="entry__header">
        <button className="icon-btn entry__back" onClick={() => { save(); onBack(); }} aria-label="Back to list"><Back /></button>
        <div className="note-page__space" />
        {!isNew && !editing && (
          <>
            <button className={`icon-btn ${note.favorite ? 'fav' : ''}`} onClick={() => change({ favorite: !note.favorite })} aria-label={note.favorite ? 'Unpin note' : 'Pin note'} title={note.favorite ? 'Unpin' : 'Pin'} aria-pressed={note.favorite}><Star filled={note.favorite} /></button>
            <button className="icon-btn" onClick={() => setPanel('share')} aria-label="Share" title="Share"><Share /></button>
            <div className="menu">
              <button className="icon-btn" onClick={() => setPanel(panel === 'menu' ? '' : 'menu')} aria-label="More" title="More" aria-haspopup="menu" aria-expanded={panel === 'menu'}><Dots /></button>
              {panel === 'menu' && (
                <>
                  <div className="menu__backdrop" onClick={() => setPanel('')} />
                  <div className="menu__list" role="menu">
                    {menu('Move to folder', () => { setFolder(note.folder); setPanel('folder'); })}
                    {menu(`Earlier versions (${note.versions?.length ?? 0})`, () => setPanel('history'))}
                    {menu('Tags and more fields', onEditDetails)}
                    {menu(note.concealed ? 'Stop hiding' : 'Hide until revealed', () => change({ concealed: !note.concealed }))}
                    {menu(note.rich ? 'Show as plain text' : 'Show formatting', () => change({ rich: !note.rich }))}
                    {checks && !hidden && menu('Move ticked to bottom', () => rewrite(tickedToBottom))}
                    {checks && !hidden && menu('Untick all', () => rewrite(untickAll))}
                    {checks && !hidden && menu('Remove ticked', () => rewrite(removeTicked))}
                    {!hidden && menu('Export as Markdown', () => downloadText(`${fileName}.md`, `# ${note.title}\n\n${note.notes}\n`, 'text/markdown'))}
                    {!hidden && menu('Print or save as PDF', () => window.setTimeout(() => window.print(), 100))}
                    {menu('Duplicate', onDuplicate)}
                    {menu(note.archivedAt ? 'Unarchive' : 'Archive', onArchive)}
                    {menu('Delete', onDelete, true)}
                  </div>
                </>
              )}
            </div>
          </>
        )}
        {editing ? <button className="btn btn--primary" onClick={() => { save(); if (isNew && !textRef.current.title.trim() && !textRef.current.notes.trim()) onBack(); else setEditing(false); }}>Done</button> : <button className="btn" onClick={startEditing}><Pen /> Edit</button>}
      </header>

      {editing ? (
        <>
          <input className="note-page__title" aria-label="Title" placeholder="Title" maxLength={200} value={text.title} onChange={(e) => type({ title: e.target.value })} onBlur={() => save()}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); area.current?.focus(); } }} />
          <div className="note-tools" role="toolbar" aria-label="Formatting">
            {tool('Heading', () => edit((v, a, b) => styleLines(v, a, b, 'heading')), <b>Aa</b>)}
            {tool('Bold', () => edit((v, a, b) => wrap(v, a, b, '**')), <b>B</b>)}
            {tool('Italic', () => edit((v, a, b) => wrap(v, a, b, '*')), <i>I</i>)}
            {tool('Strikethrough', () => edit((v, a, b) => wrap(v, a, b, '~~')), <s>S</s>)}
            {tool('Highlight', () => edit((v, a, b) => wrap(v, a, b, '==')), <mark>H</mark>)}
            {tool('Checklist', () => edit((v, a, b) => styleLines(v, a, b, 'check')), <Checklist />)}
            {tool('Bulleted list', () => edit((v, a, b) => styleLines(v, a, b, 'bullet')), <Bullets />)}
            {tool('Numbered list', () => edit((v, a, b) => styleLines(v, a, b, 'number')), <span className="small">1.2.</span>)}
            {tool('Quote', () => edit((v, a, b) => styleLines(v, a, b, 'quote')), <b>”</b>)}
            {tool('Exact text', () => edit((v, a, b) => wrap(v, a, b, '`')), <code>{'<>'}</code>)}
            {tool('Table', () => edit((v, a) => insertBlock(v, a, NEW_TABLE)), <Table />)}
            {tool('Divider', () => edit((v, a) => insertBlock(v, a, '---')), <b>—</b>)}
            {tool('Link to a note', () => setPanel(panel === 'link' ? '' : 'link'), <Link />)}
            {tool('Add photos', () => photos.current?.click(), <Photo />)}
            {tool('Sketch', () => setPanel('sketch'), <Pen />)}
            {tool('Attach files', () => files.current?.click(), <FileIcon />)}
          </div>
          {panel === 'link' && (
            <select aria-label="Note to link to" value="" autoFocus onChange={(e) => {
              const to = notes.find((n) => n.id === e.target.value);
              setPanel('');
              if (to) edit((_, a, b) => { const insert = `[${to.title.replace(/[[\]\n]/g, ' ').trim() || 'Note'}](note:${to.id})`; return { start: a, end: b, insert, from: a + insert.length, to: a + insert.length }; });
            }}>
              <option value="" disabled>Choose a note…</option>
              {notes.filter((n) => n.id !== note.id).map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
            </select>
          )}
          {isNew && !text.notes && (
            <div className="row-inline" aria-label="Templates">
              {TEMPLATES.map((t) => <button key={t.name} type="button" className="btn" onClick={() => { type({ notes: t.notes, title: textRef.current.title || (t.name === 'Checklist' ? '' : t.name) }); requestAnimationFrame(() => area.current?.focus()); }}>{t.name}</button>)}
            </div>
          )}
          <textarea ref={area} className="note-page__text" aria-label="Note" placeholder="Start writing…" value={text.notes} onChange={(e) => type({ notes: e.target.value })} onBlur={() => save()} onKeyDown={onKeyDown} autoFocus />
          {!note.rich && <p className="small muted">Formatting is off for this note, so it is shown exactly as typed.</p>}
        </>
      ) : (
        <div className="note-page__paper">
          <h2 className="note-page__heading">{note.title}</h2>
          <p className="small muted">{fmtDate(note.updatedAt)}{note.folder && <> · <Folder width={13} height={13} /> {note.folder}</>}</p>
          {hidden ? (
            <button className="btn" onClick={() => setRevealed(true)}><Eye /> Reveal note</button>
          ) : note.notes ? (
            note.rich
              ? <RichNote notes={note.notes} onToggle={toggle} noteTitle={titleOf} onOpenNote={onOpenNote} />
              : <NoteBody notes={note.notes} onToggle={toggle} />
          ) : !note.images.length && <p className="muted">This note is empty.</p>}
        </div>
      )}

      {busy && <p className="muted" role="status">Encrypting…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <input ref={photos} type="file" accept="image/*" multiple hidden aria-label="Photos" onChange={(e) => { attach([...(e.target.files ?? [])], addImage); e.target.value = ''; }} />
      <input ref={files} type="file" multiple hidden aria-label="Files" onChange={(e) => { attach([...(e.target.files ?? [])], addFile); e.target.value = ''; }} />
      {!hidden && <Images cloud={cloud} images={note.images} onRemove={editing ? (id) => onWrite((n) => stamp(n, { images: n.images.filter((i) => i.id !== id) })) : undefined} />}

      {!editing && !hidden && note.customFields.length > 0 && (
        <div className="panel">{note.customFields.map((f) => <Field key={f.id} label={f.label || 'Custom field'} value={f.value} secret={f.secret} clipboardClearSeconds={clipboardClearSeconds} />)}</div>
      )}
      {!editing && backlinks.length > 0 && (
        <section className="panel stack stack--tight"><h3>Linked from</h3>{backlinks.map((n) => <div key={n.id}><button className="link" onClick={() => onOpenNote(n.id)}>{n.title}</button></div>)}</section>
      )}
      {!editing && note.tags.length > 0 && <div className="row-inline">{note.tags.map((t) => <span key={t} className="tag"><Tag width={12} height={12} /> {t}</span>)}</div>}
      <footer className="entry__footer">
        <span className="muted small">{words} {words === 1 ? 'word' : 'words'}{!isNew && ` · Created ${fmtDate(note.createdAt)}`}{editing && ' · Saves by itself'}</span>
        {!editing && !hidden && note.notes && <button className="btn btn--ghost" onClick={copy}><Copy /> Copy note</button>}
        {editing && !isNew && <button className="btn btn--ghost danger" onClick={onDelete}><Trash /> Delete</button>}
      </footer>

      {panel === 'share' && <ShareDialog cloud={cloud} entry={note} onShares={(shares) => change({ shares })} onClose={() => setPanel('')} />}
      {panel === 'sketch' && <Sketch onCancel={() => setPanel('')} onDone={(f) => { setPanel(''); attach([f], addImage); }} />}
      {panel === 'folder' && (
        <form className="panel stack" onSubmit={(e) => { e.preventDefault(); change({ folder: folder.trim() }); setPanel(''); }}>
          <label className="field"><span>Folder</span><input list="note-folders" value={folder} maxLength={60} autoFocus onChange={(e) => setFolder(e.target.value)} placeholder="Choose or type a new name" /></label>
          <datalist id="note-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          <div className="row-inline"><button className="btn btn--primary">Move</button><button type="button" className="btn" onClick={() => setPanel('')}>Cancel</button></div>
        </form>
      )}
      {panel === 'history' && (
        <section className="panel stack">
          <header className="kv__row"><h3 className="kv__value">Earlier versions</h3><button className="btn" onClick={() => setPanel('')}>Close</button></header>
          {!note.versions?.length && <p className="muted">Earlier versions appear here after you change the note.</p>}
          {!hidden && note.versions?.map((v) => (
            <details key={v.replacedAt}>
              <summary>{fmtDate(v.savedAt)}{v.title !== note.title && ` · ${v.title}`}</summary>
              <div className="notes note-page__old">{v.notes}</div>
              <button className="btn" onClick={() => restore(v)}>Restore this version</button>
            </details>
          ))}
        </section>
      )}
    </article>
  );
}
