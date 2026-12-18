import { useState, type FormEvent } from 'react';
import type { Entry } from '../lib/types';
import { DEFAULT_GENERATOR, generatePassword } from '../lib/password';
import { StrengthMeter } from './StrengthMeter';
import { TYPE_META } from './typeMeta';
import { Back, Eye, EyeOff, Refresh } from './Icons';

interface Props {
  initial: Entry;
  isNew: boolean;
  onSave: (e: Entry) => void;
  onCancel: () => void;
}

export function EntryEditor({ initial, isNew, onSave, onCancel }: Props) {
  const [entry, setEntry] = useState<Entry>(initial);
  const [show, setShow] = useState(isNew);
  const set = (patch: Partial<Entry>) => setEntry((e) => ({ ...e, ...patch }) as Entry);
  const { label } = TYPE_META[entry.type];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSave(entry);
  };

  const text = (key: string, lbl: string, props: Record<string, unknown> = {}) => (
    <label className="field">
      <span>{lbl}</span>
      <input
        value={(entry as unknown as Record<string, string>)[key]}
        onChange={(ev) => set({ [key]: ev.target.value } as Partial<Entry>)}
        {...props}
      />
    </label>
  );

  return (
    <form className="entry" onSubmit={submit}>
      <header className="entry__header">
        <button type="button" className="icon-btn entry__back" onClick={onCancel} aria-label="Cancel"><Back /></button>
        <div className="entry__heading">
          <h2>{isNew ? `New ${label.toLowerCase()}` : `Edit ${label.toLowerCase()}`}</h2>
        </div>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn btn--primary">Save</button>
      </header>

      <div className="panel stack">
        {text('title', 'Name', { autoFocus: true, required: true, placeholder: entry.type === 'login' ? 'e.g. GitHub' : entry.type === 'card' ? 'e.g. Personal Visa' : 'e.g. Wi-Fi details' })}

        {entry.type === 'login' && (
          <>
            {text('username', 'Username or email', { autoComplete: 'off' })}
            <label className="field">
              <span>Password</span>
              <div className="input-group">
                <input
                  className="mono"
                  type={show ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={entry.password}
                  onChange={(e) => set({ password: e.target.value })}
                />
                <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff /> : <Eye />}
                </button>
                <button type="button" className="icon-btn" title="Generate password" aria-label="Generate password"
                  onClick={() => { set({ password: generatePassword(DEFAULT_GENERATOR) }); setShow(true); }}>
                  <Refresh />
                </button>
              </div>
            </label>
            <StrengthMeter password={entry.password} />
            {text('url', 'Website', { type: 'text', inputMode: 'url', placeholder: 'https://example.com' })}
          </>
        )}

        {entry.type === 'card' && (
          <>
            {text('cardholder', 'Cardholder name', { autoComplete: 'off' })}
            {text('number', 'Card number', { inputMode: 'numeric', autoComplete: 'off', className: 'mono' })}
            <div className="row">
              {text('expiry', 'Expiry (MM/YY)', { placeholder: 'MM/YY', autoComplete: 'off', className: 'mono' })}
              {text('cvv', 'Security code', { inputMode: 'numeric', autoComplete: 'off', className: 'mono', type: 'password' })}
            </div>
          </>
        )}

        <label className="field">
          <span>Notes</span>
          <textarea rows={entry.type === 'note' ? 12 : 4} value={entry.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>
      </div>
    </form>
  );
}
