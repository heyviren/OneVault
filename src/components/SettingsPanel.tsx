import { useRef, useState, type FormEvent } from 'react';
import type { VaultData } from '../lib/types';
import { isVaultFile, newSession, openVaultFile, sealVault, type Session } from '../lib/vault';
import { downloadJson } from '../lib/download';
import { StrengthMeter } from './StrengthMeter';
import { useToast } from './Toast';

interface Props {
  data: VaultData;
  session: Session;
  onChange: (d: VaultData) => void;
  onChangePassword: (s: Session, newPassword: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export function SettingsPanel({ data, session, onChange, onChangePassword, onDeleteAccount }: Props) {
  const toast = useToast();
  const setSetting = (k: keyof VaultData['settings'], v: number) => onChange({ ...data, settings: { ...data.settings, [k]: v } });

  // --- change master password
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [pwError, setPwError] = useState('');
  const [busy, setBusy] = useState(false);

  const changePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError('');
    if (next.length < 10) return setPwError('Use at least 10 characters.');
    if (next !== confirm) return setPwError('New passwords do not match.');
    setBusy(true);
    try {
      // Verify the current password before re-encrypting.
      await openVaultFile(await sealVault(session, data), current).catch(() => {
        throw new Error('Current password is incorrect.');
      });
      await onChangePassword(await newSession(next), next);
      setCurrent(''); setNext(''); setConfirm('');
      toast.show('Master password changed');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not change password.');
    } finally {
      setBusy(false);
    }
  };

  // --- backup / import
  const fileInput = useRef<HTMLInputElement>(null);
  const [importPw, setImportPw] = useState('');
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const [importError, setImportError] = useState('');

  const exportBackup = async () => {
    const file = await sealVault(session, data);
    downloadJson(`onevault-backup-${new Date().toISOString().slice(0, 10)}.json`, file);
    toast.show('Encrypted backup downloaded');
  };

  const doImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingImport) return;
    setImportError('');
    try {
      const parsed = JSON.parse(await pendingImport.text());
      if (!isVaultFile(parsed)) throw new Error('That file is not a OneVault backup.');
      const opened = await openVaultFile(parsed, importPw).catch(() => {
        throw new Error('Incorrect password for that backup.');
      });
      const existing = new Set(data.entries.map((x) => x.id));
      const incoming = opened.data.entries.filter((x) => !existing.has(x.id) && !data.deleted[x.id]);
      onChange({ ...data, entries: [...data.entries, ...incoming] });
      toast.show(`Imported ${incoming.length} item${incoming.length === 1 ? '' : 's'}`);
      setPendingImport(null);
      setImportPw('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  // --- danger zone
  const [deleteText, setDeleteText] = useState('');
  const [deleting, setDeleting] = useState(false);

  return (
    <div className="page__inner">
      <h1>Settings</h1>

      <section className="panel stack">
        <h2>Security</h2>
        <label className="field">
          <span>Auto-lock after inactivity</span>
          <select value={data.settings.autoLockMinutes} onChange={(e) => setSetting('autoLockMinutes', Number(e.target.value))}>
            {[1, 5, 15, 30, 60].map((m) => <option key={m} value={m}>{m} minute{m > 1 ? 's' : ''}</option>)}
            <option value={0}>Never</option>
          </select>
        </label>
        <label className="field">
          <span>Clear copied secrets from clipboard</span>
          <select value={data.settings.clipboardClearSeconds} onChange={(e) => setSetting('clipboardClearSeconds', Number(e.target.value))}>
            {[10, 30, 60, 120].map((s) => <option key={s} value={s}>After {s} seconds</option>)}
            <option value={0}>Never</option>
          </select>
        </label>
      </section>

      <form className="panel stack" onSubmit={changePassword}>
        <h2>Change master password</h2>
        <label className="field"><span>Current password</span>
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
        </label>
        <label className="field"><span>New password</span>
          <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required />
        </label>
        <StrengthMeter password={next} />
        <label className="field"><span>Confirm new password</span>
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
        </label>
        {pwError && <p className="error" role="alert">{pwError}</p>}
        <div><button className="btn btn--primary" disabled={busy}>{busy ? 'Re-encrypting…' : 'Change password'}</button></div>
      </form>

      <section className="panel stack">
        <h2>Backup</h2>
        <p className="muted">Your vault syncs automatically. Backups are an extra, offline copy — still encrypted with your master password.</p>
        <div className="row-inline">
          <button className="btn" onClick={exportBackup}>Download encrypted backup</button>
          <button className="btn" onClick={() => fileInput.current?.click()}>Import from backup…</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden
            onChange={(e) => { setPendingImport(e.target.files?.[0] ?? null); setImportError(''); e.target.value = ''; }} />
        </div>
        {pendingImport && (
          <form className="stack" onSubmit={doImport}>
            <p className="small">Merge items from <strong>{pendingImport.name}</strong> into this vault.</p>
            <label className="field"><span>Backup's master password</span>
              <input type="password" autoFocus value={importPw} onChange={(e) => setImportPw(e.target.value)} required />
            </label>
            {importError && <p className="error" role="alert">{importError}</p>}
            <div className="row-inline">
              <button className="btn btn--primary">Import</button>
              <button type="button" className="btn" onClick={() => setPendingImport(null)}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      <section className="panel stack panel--danger">
        <h2>Delete account</h2>
        <p className="muted">Permanently delete your OneVault account and every item in your vault, on all devices. This cannot be undone.</p>
        <label className="field"><span>Type <strong>DELETE</strong> to confirm</span>
          <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
        </label>
        <div>
          <button className="btn btn--danger" disabled={deleteText !== 'DELETE' || deleting}
            onClick={async () => {
              setDeleting(true);
              try { await onDeleteAccount(); } catch (err) { toast.show(err instanceof Error ? err.message : 'Delete failed'); setDeleting(false); }
            }}>
            {deleting ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </section>
    </div>
  );
}
