import { useState } from 'react';
import { safeHref } from '../lib/health';
import { dayKey } from '../lib/calendar';
import { nextRenewal } from '../lib/dates';
import { isSecret, recordKind, renewsItself, wifiCode } from '../lib/records';
import { newSshKey } from '../lib/ssh';
import type { RecordEntry } from '../lib/types';
import { Field } from './Field';
import { QrCode } from './QrCode';

export function RecordView({ entry, clipboardClearSeconds }: { entry: RecordEntry; clipboardClearSeconds: number }) {
  const [qr, setQr] = useState(false);
  const f = entry.fields;
  return (
    <>
      {recordKind(entry).fields.map((x) => (
        <Field key={x.key} label={x.label} value={x.key === 'renews' && renewsItself(entry) ? nextRenewal(f.renews, f.cycle, dayKey(new Date())) : f[x.key] ?? ''} secret={isSecret(x)} mono={x.key === 'publicKey' || x.key === 'fingerprint'}
          href={x.kind === 'url' ? safeHref(f[x.key] ?? '') : undefined} clipboardClearSeconds={clipboardClearSeconds}
          format={x.kind === 'date' ? (v) => new Date(`${v}T12:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' }) : undefined} />
      ))}
      {entry.kind === 'wifi' && f.network && (
        <div className="kv">
          <button type="button" className="btn" onClick={() => setQr(!qr)}>{qr ? 'Hide QR code' : 'Show QR code to join'}</button>
          {qr && <><QrCode text={wifiCode(f)} label={`QR code to join ${f.network}`} /><p className="small muted">Point a phone camera at it to join. It contains the Wi-Fi password.</p></>}
        </div>
      )}
    </>
  );
}

export function RecordInputs({ entry, show, onChange }: { entry: RecordEntry; show: boolean; onChange: (fields: Record<string, string>) => void }) {
  const [error, setError] = useState('');
  const f = entry.fields;
  const set = (key: string, value: string) => onChange({ ...f, [key]: value });
  const generate = async () => {
    try {
      onChange({ ...f, ...(await newSshKey(entry.title)) });
      setError('');
    } catch {
      setError('This browser cannot make SSH keys. Update it, or paste a key you already have.');
    }
  };
  return (
    <>
      {entry.kind === 'ssh' && !f.privateKey && <div><button type="button" className="btn" onClick={generate}>Create a new key</button></div>}
      {recordKind(entry).fields.map((x) => {
        const value = f[x.key] ?? '';
        const shared = { value, autoComplete: 'off', placeholder: x.placeholder };
        return (
          <label key={x.key} className="field"><span>{x.label}</span>
            {x.kind === 'choice' ? (
              <select value={value || x.options![0]} onChange={(e) => set(x.key, e.target.value)}>{x.options!.map((o) => <option key={o}>{o}</option>)}</select>
            ) : x.kind === 'long' || (x.kind === 'secret-long' && (show || !value)) ? (
              <textarea rows={3} {...shared} spellCheck={false} className={x.kind === 'secret-long' ? 'mono' : ''} onChange={(e) => set(x.key, e.target.value)} />
            ) : x.kind === 'secret-long' ? (
              // A one-line password box would drop the line breaks, so it is only edited when shown.
              <input type="password" value={value} readOnly />
            ) : (
              <input {...shared} type={x.kind === 'date' ? 'date' : x.kind === 'secret' && !show ? 'password' : 'text'} className={x.kind === 'secret' ? 'mono' : ''} onChange={(e) => set(x.key, e.target.value)} />
            )}
          </label>
        );
      })}
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
