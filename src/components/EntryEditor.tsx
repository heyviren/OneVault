import { useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import type { Cloud } from '../lib/cloud';
import { addFile, addImage, MAX_IMAGES } from '../lib/images';
import { cardBrand, isValidCardNumber } from '../lib/cards';
import { parseTags } from '../lib/entries';
import { otpauthLabel, readQr } from '../lib/qr';
import { parseWifiCode, recordKind } from '../lib/records';
import { parseTotp } from '../lib/totp';
import { isPerson, parseVcf } from '../lib/people';
import type { CustomField, Entry } from '../lib/types';
import { DEFAULT_GENERATOR, generatePassword } from '../lib/password';
import { Images } from './Images';
import { StrengthMeter } from './StrengthMeter';
import { RecordInputs } from './RecordFields';
import { useToast } from './Toast';
import { typeLabel } from './typeMeta';
import { Back, Eye, EyeOff, File as FileIcon, Photo, Plus, Refresh, Trash } from './Icons';

interface Props {
  cloud: Cloud;
  initial: Entry;
  isNew: boolean;
  knownTags: string[];
  folders: string[];
  onSave: (e: Entry) => void;
  onCancel: () => void;
}

export function EntryEditor({ cloud, initial, isNew, knownTags, folders, onSave, onCancel }: Props) {
  const [entry, setEntry] = useState<Entry>(initial);
  const [show, setShow] = useState(isNew);
  const set = (patch: Partial<Entry>) => setEntry((e) => ({ ...e, ...patch }) as Entry);
  const [tags, setTags] = useState(initial.tags.join(', '));
  const [error, setError] = useState('');
  const toast = useToast();
  const label = typeLabel(entry);
  const qrInput = useRef<HTMLInputElement>(null);

  const scan = async (file: File) => {
    setError('');
    const text = await readQr(file).catch(() => null);
    if (!text) return setError('No QR code was found in that picture. Try a closer or sharper one.');
    if (entry.type === 'login') {
      if (/^otpauth-migration:/i.test(text)) return setError('That code moves many accounts at once, which is not supported. Use the QR code from the website itself.');
      if (!parseTotp(text) || !/^otpauth:/i.test(text)) return setError('That QR code is not a two-factor code.');
      const { issuer, account } = otpauthLabel(text);
      setEntry((e) => (e.type === 'login' ? { ...e, totp: text, title: e.title || issuer || account, username: e.username || account } : e));
    } else if (isPerson(entry)) {
      const found = parseVcf(text)[0];
      if (!found) return setError('That QR code is not a contact card.');
      setEntry((e) => (e.type === 'record' ? { ...e, title: e.title || found.title, fields: { ...e.fields, ...found.fields }, notes: e.notes || found.notes } : e));
    } else if (entry.type === 'record') {
      const wifi = parseWifiCode(text);
      if (!wifi) return setError('That QR code is not for Wi-Fi.');
      setEntry((e) => (e.type === 'record' ? { ...e, title: e.title || wifi.network, fields: { ...e.fields, ...wifi } } : e));
    }
    toast.show('QR code added');
  };
  const scanButton = (
    <div>
      <button type="button" className="btn" onClick={() => qrInput.current?.click()}><Photo /> Scan QR code</button>
      <input ref={qrInput} type="file" accept="image/*" hidden aria-label="Picture of a QR code" onChange={(e) => { const f = e.target.files?.[0]; if (f) scan(f); e.target.value = ''; }} />
    </div>
  );

  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const attach = async (files: File[], add = addImage) => {
    setError('');
    if (entry.images.length + files.length > MAX_IMAGES) return setError(`An item can hold up to ${MAX_IMAGES} photos and files.`);
    setUploading(true);
    try {
      for (const file of files) {
        const image = await add(cloud, file);
        setEntry((e) => ({ ...e, images: [...e.images, image] }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That could not be added.');
    } finally {
      setUploading(false);
    }
  };

  const onPaste = (e: ClipboardEvent) => {
    const pictures = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'));
    if (!pictures.length) return;
    e.preventDefault();
    attach(pictures);
  };

  const setField = (id: string, patch: Partial<CustomField>) =>
    set({ customFields: entry.customFields.map((f) => (f.id === id ? { ...f, ...patch } : f)) });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (entry.type === 'login' && entry.totp.trim() && !parseTotp(entry.totp)) {
      return setError('That two-factor key is not valid. Paste the setup key or the otpauth:// link the website gives you.');
    }
    onSave({ ...entry, tags: parseTags(tags) });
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
    <form className="entry" onSubmit={submit} onPaste={onPaste}>
      <header className="entry__header">
        <button type="button" className="icon-btn entry__back" onClick={onCancel} aria-label="Cancel"><Back /></button>
        <div className="entry__heading">
          <h2>{isNew ? 'New' : 'Edit'} {/^(Wi-Fi|API|SSH)/.test(label) ? label : label.toLowerCase()}</h2>
        </div>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button className="btn btn--primary" disabled={uploading}>Save</button>
      </header>

      <div className="panel stack">
        {text('title', 'Name', { autoFocus: true, required: true, placeholder: entry.type === 'login' ? 'e.g. GitHub' : entry.type === 'card' ? 'e.g. Personal Visa' : entry.type === 'identity' ? 'e.g. Passport' : entry.type === 'bank' ? 'e.g. Savings account' : entry.type === 'record' ? `e.g. ${recordKind(entry).example}` : 'e.g. Wi-Fi details' })}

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
            {text('totp', 'Two-factor key (optional)', { placeholder: 'Setup key or otpauth:// link', autoComplete: 'off', spellCheck: false, className: 'mono', type: show ? 'text' : 'password' })}
            {scanButton}
          </>
        )}

        {entry.type === 'card' && (
          <>
            {text('cardholder', 'Cardholder name', { autoComplete: 'off' })}
            {text('number', 'Card number', { inputMode: 'numeric', autoComplete: 'off', className: 'mono' })}
            {entry.number && (
              <p className="small muted">
                {isValidCardNumber(entry.number) ? cardBrand(entry.number) || 'Valid card number' : 'This number does not look complete or correct. Check the digits.'}
              </p>
            )}
            <div className="row">
              {text('expiry', 'Expiry (MM/YY)', { placeholder: 'MM/YY', autoComplete: 'off', className: 'mono' })}
              {text('cvv', 'Security code', { inputMode: 'numeric', autoComplete: 'off', className: 'mono', type: 'password' })}
            </div>
            {text('pin', 'PIN', { inputMode: 'numeric', autoComplete: 'off', className: 'mono', type: 'password' })}
          </>
        )}

        {entry.type === 'identity' && (
          <>
            {text('fullName', 'Full name', { autoComplete: 'off' })}
            <div className="row">
              {text('email', 'Email', { autoComplete: 'off', inputMode: 'email' })}
              {text('phone', 'Phone', { autoComplete: 'off', inputMode: 'tel' })}
            </div>
            {text('birthDate', 'Date of birth', { type: 'date' })}
            {text('address', 'Address', { autoComplete: 'off' })}
            {text('documentType', 'Document type', { placeholder: 'Passport, driving licence, tax ID…', autoComplete: 'off' })}
            <div className="row">
              {text('documentNumber', 'Document number', { autoComplete: 'off', className: 'mono' })}
              {text('documentExpiry', 'Document expiry', { type: 'date' })}
            </div>
          </>
        )}

        {entry.type === 'record' && (
          <>
            {(entry.kind === 'wifi' || entry.kind === 'person') && scanButton}
            <RecordInputs entry={entry} show={show} onChange={(fields) => setEntry((e) => ({ ...e, fields }) as Entry)} />
            {entry.kind !== 'person' && <label className="check"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show secrets while editing</label>}
          </>
        )}

        {entry.type === 'bank' && (
          <>
            {text('bankName', 'Bank', { autoComplete: 'off' })}
            {text('accountHolder', 'Account holder', { autoComplete: 'off' })}
            {text('accountNumber', 'Account number or IBAN', { autoComplete: 'off', className: 'mono' })}
            <div className="row">
              {text('routingCode', 'IFSC, routing or sort code', { autoComplete: 'off', className: 'mono' })}
              {text('swift', 'SWIFT / BIC', { autoComplete: 'off', className: 'mono' })}
            </div>
            {text('pin', 'PIN', { inputMode: 'numeric', autoComplete: 'off', className: 'mono', type: 'password' })}
          </>
        )}

        <label className="field">
          <span>Notes</span>
          <textarea rows={entry.type === 'note' ? 12 : 4} value={entry.notes} onChange={(e) => set({ notes: e.target.value })} />
        </label>
        {entry.type === 'note' && (
          <>
            <div>
              <button type="button" className="btn" onClick={() => set({ notes: `${entry.notes}${entry.notes && !entry.notes.endsWith('\n') ? '\n' : ''}- [ ] ` })}>
                <Plus /> Checklist item
              </button>
            </div>
            <label className="check">
              <input type="checkbox" checked={entry.concealed} onChange={(e) => set({ concealed: e.target.checked })} />
              Hide this note until I reveal it
            </label>
            <label className="check">
              <input type="checkbox" checked={entry.rich} onChange={(e) => set({ rich: e.target.checked })} />
              Show Markdown as formatting
            </label>
            {text('folder', 'Folder', { list: 'editor-folders', maxLength: 60, autoComplete: 'off' })}
            <datalist id="editor-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>
          </>
        )}

        <Images cloud={cloud} images={entry.images} onRemove={(id) => set({ images: entry.images.filter((i) => i.id !== id) })} />
        <div>
          <button type="button" className="btn" disabled={uploading} onClick={() => photoInput.current?.click()}><Photo /> {uploading ? 'Encrypting…' : 'Add photos'}</button>
          <input ref={photoInput} type="file" accept="image/*" multiple hidden aria-label="Photos"
            onChange={(e) => { attach([...(e.target.files ?? [])]); e.target.value = ''; }} />{' '}
          <button type="button" className="btn" disabled={uploading} onClick={() => fileInput.current?.click()}><FileIcon /> Attach files</button>
          <input ref={fileInput} type="file" multiple hidden aria-label="Files"
            onChange={(e) => { attach([...(e.target.files ?? [])], addFile); e.target.value = ''; }} />
        </div>

        {entry.customFields.map((f) => (
          <div key={f.id} className="custom-field">
            <input aria-label="Field name" placeholder="Field name" value={f.label} onChange={(e) => setField(f.id, { label: e.target.value })} />
            <input aria-label="Field value" placeholder="Value" autoComplete="off" type={f.secret && !show ? 'password' : 'text'} value={f.value} onChange={(e) => setField(f.id, { value: e.target.value })} />
            <label className="check"><input type="checkbox" checked={f.secret} onChange={(e) => setField(f.id, { secret: e.target.checked })} /> Secret</label>
            <button type="button" className="icon-btn" aria-label="Remove field" title="Remove field" onClick={() => set({ customFields: entry.customFields.filter((x) => x.id !== f.id) })}><Trash /></button>
          </div>
        ))}
        <div>
          <button type="button" className="btn" onClick={() => set({ customFields: [...entry.customFields, { id: crypto.randomUUID(), label: '', value: '', secret: false }] })}>
            <Plus /> Add custom field
          </button>
        </div>

        <label className="field">
          <span>{isPerson(entry) ? 'Groups' : 'Tags'} (separate with commas)</span>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={knownTags.slice(0, 3).join(', ') || 'work, family'} autoComplete="off" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </form>
  );
}
