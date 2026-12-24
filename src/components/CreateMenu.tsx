import { useEffect, useRef, useState } from 'react';
import { Calendar, Key, Note, Photo, Plus, Spark, Users, Wallet } from './Icons';

export type Creation = 'note' | 'reminder' | 'expense' | 'login' | 'person';
const CHOICES = [['note', 'Note', Note], ['reminder', 'Reminder', Calendar], ['expense', 'Expense', Wallet], ['login', 'Password', Key], ['person', 'Person', Users]] as const;

/** The chat and + buttons: always in the bottom corner. */
export function CreateMenu({ onCreate, onPhotos, onChat }: { onCreate: (what: Creation) => void; onPhotos: (files: File[]) => void; onChat: () => void }) {
  const [open, setOpen] = useState(false);
  const photos = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  return (
    <div className={`create ${open ? 'create--open' : ''}`}>
      {open && (
        <>
          <div className="menu__backdrop" onClick={() => setOpen(false)} />
          <div className="menu__list" role="menu" aria-label="Create">
            {CHOICES.map(([what, label, Icon]) => <button key={what} role="menuitem" onClick={() => { setOpen(false); onCreate(what); }}><Icon /> {label}</button>)}
            <button role="menuitem" onClick={() => { setOpen(false); photos.current?.click(); }}><Photo /> Photo</button>
          </div>
        </>
      )}
      {!open && (
        <button className="orb" aria-label="Chat with AI" title="Chat with AI" onClick={onChat}>
          <span className="orb__ring" /><span className="orb__face"><Spark width={26} height={26} /></span>
        </button>
      )}
      <button ref={button} className="create__button" aria-label="Create" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}><Plus width={24} height={24} /></button>
      <input ref={photos} type="file" accept="image/*" multiple hidden aria-label="Photos to save" onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onPhotos(files); }} />
    </div>
  );
}
