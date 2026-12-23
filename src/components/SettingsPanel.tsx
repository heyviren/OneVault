import { useEffect, useRef, useState, type FormEvent } from 'react';
import { biometricAvailable, biometricEnabled, biometricError, biometricName, disableBiometric, enableBiometric } from '../lib/biometric';
import type { Cloud, EncryptedImage } from '../lib/cloud';
import { isAppleMobile, isInstalled } from '../lib/device';
import { loginsToCsv } from '../lib/exportCsv';
import type { VaultData } from '../lib/types';
import { entriesFromCsv, withoutDuplicates } from '../lib/importCsv';
import { savedTheme, saveTheme, THEMES, type Theme } from '../lib/theme';
import { isVaultFile, newSession, openVaultFile, sealVault, type Session } from '../lib/vault';
import { downloadJson, downloadText } from '../lib/download';
import { Avatar } from './Avatar';
import { BackupsPanel } from './BackupsPanel';
import { EmergencyPanel } from './EmergencyPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { RecoveryPanel } from './RecoveryPanel';
import { StrengthMeter } from './StrengthMeter';
import { useToast } from './Toast';

interface Props {
  /** The part to scroll to. */
  opening: { section?: string } | null;
  cloud: Cloud;
  email: string;
  onShareNotes: (on: boolean) => Promise<void>;
  onLock: () => void;
  onSignOut: () => void;
  onAddUser: () => void;
  data: VaultData;
  session: Session;
  onChange: (d: VaultData) => void;
  onChangePassword: (s: Session, newPassword: string, currentPassword: string) => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
}

export function SettingsPanel({ opening, onShareNotes, cloud, email, onLock, onSignOut, onAddUser, data, session, onChange, onChangePassword, onDeleteAccount }: Props) {
  const toast = useToast();
  useEffect(() => {
    const heading = opening?.section && document.getElementById(`set-${opening.section}`);
    if (!heading) return;
    heading.scrollIntoView({ block: 'start' });
    heading.focus({ preventScroll: true });
  }, [opening]);
  const setSetting = (k: keyof VaultData['settings'], v: number) => onChange({ ...data, settings: { ...data.settings, [k]: v, updatedAt: Date.now() } });

  const verify = (password: string) =>
    sealVault(session, data).then((f) => openVaultFile(f, password)).catch(() => {
      throw new Error('That master password is incorrect.');
    });

  // --- Face ID, fingerprint, Windows Hello
  const bioName = biometricName();
  const [bioAvailable, setBioAvailable] = useState<boolean | null>(null);
  const [bioOn, setBioOn] = useState(() => biometricEnabled(email));
  const [bioPw, setBioPw] = useState('');
  const [bioVerified, setBioVerified] = useState('');
  const [bioError, setBioError] = useState('');
  useEffect(() => { biometricAvailable().then(setBioAvailable); }, []);

  const verifyForBiometric = async (e: FormEvent) => {
    e.preventDefault();
    setBioError('');
    try {
      await verify(bioPw);
      setBioVerified(bioPw);
    } catch (err) {
      setBioError(biometricError(err));
    }
    setBioPw('');
  };

  const turnOnBiometric = async () => {
    setBioError('');
    try {
      await enableBiometric(email, bioVerified);
      setBioOn(true);
      toast.show(`${bioName} is on`);
    } catch (err) {
      setBioError(biometricError(err));
    }
    setBioVerified('');
  };

  // --- notes shared with assistants
  const notesShared = !!data.settings.shareNotes;
  const [askShare, setAskShare] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState('');

  const shareNotes = async (on: boolean) => {
    setShareError('');
    setShareBusy(true);
    try {
      await onShareNotes(on);
      toast.show(on ? 'Assistants can edit your notes' : 'Notes are private again');
    } catch (err) {
      setShareError((err as Error).message);
    }
    setAskShare(false);
    setShareBusy(false);
  };

  // --- unencrypted export for the phone's own autofill
  const [exportTarget, setExportTarget] = useState<'apple' | 'google' | null>(null);
  const [exportPw, setExportPw] = useState('');
  const [exportError, setExportError] = useState('');

  const exportLogins = async (e: FormEvent) => {
    e.preventDefault();
    if (!exportTarget) return;
    setExportError('');
    try {
      await verify(exportPw);
      downloadText(`onevault-for-${exportTarget}.csv`, loginsToCsv(data.entries, exportTarget), 'text/csv');
      setExportTarget(null);
    } catch (err) {
      setExportError(biometricError(err));
    }
    setExportPw('');
  };

  // Saving happens after waiting for the server, and the vault may have changed by then.
  const latest = useRef(data);
  latest.current = data;
  const patchSettings = (change: Partial<VaultData['settings']>) => onChange({ ...latest.current, settings: { ...latest.current.settings, ...change } });

  // --- Emergency Kit, with the recovery code on it while that is being shown
  const [kitCode, setKitCode] = useState('');
  const print = (code = '') => {
    setKitCode(code);
    patchSettings({ setup: { ...latest.current.settings.setup, kit: true } });
    window.setTimeout(() => window.print());
  };
  useEffect(() => {
    const forget = () => setKitCode('');
    window.addEventListener('afterprint', forget);
    return () => window.removeEventListener('afterprint', forget);
  }, []);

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
      await onChangePassword(await newSession(next), next, current);
      setCurrent(''); setNext(''); setConfirm('');
      setBioOn(biometricEnabled(email));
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

  const [backupError, setBackupError] = useState('');

  const exportBackup = async () => {
    setBackupError('');
    const ids = new Set(data.entries.flatMap((e) => e.images.map((i) => i.id)));
    const images: Record<string, EncryptedImage> = {};
    try {
      for (const id of ids) images[id] = await cloud.getImage(id);
    } catch {
      return setBackupError('Some images could not be downloaded, so no backup was made. Check your connection and try again.');
    }
    downloadJson(`onevault-backup-${new Date().toISOString().slice(0, 10)}.json`, { ...(await sealVault(session, data)), images });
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
      const images = (parsed as { images?: Record<string, EncryptedImage> }).images ?? {};
      for (const { id } of incoming.flatMap((x) => x.images)) if (images[id]) await cloud.putImage(id, images[id]);
      onChange({ ...data, entries: [...data.entries, ...incoming] });
      toast.show(`Imported ${incoming.length} item${incoming.length === 1 ? '' : 's'}`);
      setPendingImport(null);
      setImportPw('');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  // --- import from another password manager
  const csvInput = useRef<HTMLInputElement>(null);
  const [csvError, setCsvError] = useState('');

  const importCsv = async (file: File) => {
    setCsvError('');
    try {
      const incoming = withoutDuplicates(entriesFromCsv(await file.text()), data.entries);
      if (incoming.length) onChange({ ...data, entries: [...data.entries, ...incoming] });
      toast.show(incoming.length ? `Imported ${incoming.length} item${incoming.length === 1 ? '' : 's'}` : 'Nothing new to import');
    } catch (err) {
      setCsvError(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  // --- danger zone
  const [deleteText, setDeleteText] = useState('');
  const [deletePw, setDeletePw] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [theme, setTheme] = useState(savedTheme);

  return (
    <div className="page__inner">
      <h1>Settings</h1>

      <section className="panel stack">
        <h2>User</h2>
        <div className="account-chip"><Avatar email={email} /> <span className="account-chip__email">{email}</span></div>
        <p className="muted">Everyone who uses this device can have their own user, with a separate vault, master password and settings. Nothing is shared.</p>
        <div className="row-inline">
          <button className="btn" onClick={onAddUser}>Add user</button>
          <button className="btn" onClick={onLock}>Lock or switch user</button>
          <button className="btn" onClick={onSignOut}>Sign out and remove from this device</button>
        </div>
      </section>

      <section className="panel stack">
        <h2 id="set-appearance" tabIndex={-1}>Appearance</h2>
        <div className="segments" role="group" aria-label="Appearance">
          {(Object.keys(THEMES) as Theme[]).map((t) => (
            <button key={t} className={theme === t ? 'active' : ''} aria-pressed={theme === t} onClick={() => { saveTheme(t); setTheme(t); }}>{THEMES[t].label}</button>
          ))}
        </div>
        <p className="muted">{THEMES[theme].about}</p>
      </section>

      {isAppleMobile() && !isInstalled() && (
        <section className="panel stack">
          <h2 id="set-install" tabIndex={-1}>Install on your Home Screen</h2>
          <p className="muted">In Safari, tap Share, then <strong>Add to Home Screen</strong>. OneVault then opens full screen like any other app, and works without internet.</p>
        </section>
      )}

      <section className="panel stack">
        <h2 id="set-biometric" tabIndex={-1}>Unlock with {bioName}</h2>
        {bioOn ? (
          <>
            <p className="muted">On for this user on this device. Your master password still works.</p>
            <div><button className="btn" onClick={() => { disableBiometric(email); setBioOn(false); }}>Turn off</button></div>
          </>
        ) : bioAvailable === false ? (
          <p className="muted">This device or browser has no face or fingerprint unlock set up.</p>
        ) : bioVerified ? (
          <div><button className="btn btn--primary" onClick={turnOnBiometric}>Turn on {bioName}</button></div>
        ) : (
          <form className="stack" onSubmit={verifyForBiometric}>
            <p className="muted">Anyone whose face or fingerprint is registered on this device will be able to open this vault.</p>
            <label className="field"><span>Master password</span>
              <input type="password" autoComplete="current-password" value={bioPw} onChange={(e) => setBioPw(e.target.value)} required />
            </label>
            <div><button className="btn btn--primary">Continue</button></div>
          </form>
        )}
        {bioError && <p className="error" role="alert">{bioError}</p>}
      </section>

      <NotificationsPanel cloud={cloud} email={email} />

      <EmergencyPanel cloud={cloud} session={session} keys={data.emergency ?? []} verify={verify} onKeys={(emergency) => onChange({ ...data, emergency })} />

      <section className="panel stack">
        <h2>Let assistants edit my notes</h2>
        <p className="small muted">Claude or ChatGPT can then read, change and delete your secure notes. Passwords, cards, identities, bank accounts, photos and notes set to stay hidden are never shared.</p>
        {notesShared ? (
          <>
            <p>On for connected assistants</p>
            <button className="btn" onClick={() => shareNotes(false)} disabled={shareBusy}>{shareBusy ? 'Turning off…' : 'Turn off sharing'}</button>
          </>
        ) : askShare ? (
          <>
            <p className="notice">The AI company will be able to read these notes when its assistant opens them. If any note holds a password or PIN, set that note to stay hidden first.</p>
            <div className="row-inline">
              <button className="btn btn--primary" onClick={() => shareNotes(true)} disabled={shareBusy}>{shareBusy ? 'Turning on…' : 'Allow'}</button>
              <button className="btn" onClick={() => setAskShare(false)} disabled={shareBusy}>Cancel</button>
            </div>
          </>
        ) : <button className="btn" onClick={() => setAskShare(true)}>Turn on sharing</button>}
        {shareError && <p className="error" role="alert">{shareError}</p>}
      </section>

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

      <RecoveryPanel cloud={cloud} email={email} session={session} saved={data.settings.recovery} verify={verify} onPrint={print}
        onSaved={(recovery) => patchSettings({ recovery })} />

      <form className="panel stack" onSubmit={changePassword}>
        <h2 id="set-password" tabIndex={-1}>Change master password</h2>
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

      <BackupsPanel cloud={cloud} data={data} session={session} onChange={onChange} />

      <section className="panel stack">
        <h2 id="set-backup" tabIndex={-1}>Backup</h2>
        <p className="muted">Your vault syncs automatically. Backups are an extra, offline copy, images included — still encrypted with your master password.</p>
        <div className="row-inline">
          <button className="btn" onClick={exportBackup}>Download encrypted backup</button>
          <button className="btn" onClick={() => fileInput.current?.click()}>Import from backup…</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden
            onChange={(e) => { setPendingImport(e.target.files?.[0] ?? null); setImportError(''); e.target.value = ''; }} />
        </div>
        {backupError && <p className="error" role="alert">{backupError}</p>}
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

      <section className="panel stack">
        <h2 id="set-import" tabIndex={-1}>Import from another app</h2>
        <p className="muted">
          Bring in logins from a CSV exported by Chrome, Edge, Firefox, Safari, Bitwarden, LastPass or 1Password. The file is read
          on this device only. It holds your passwords unencrypted, so delete it once the import is done.
        </p>
        <div>
          <button className="btn" onClick={() => csvInput.current?.click()}>Import CSV…</button>
          <input ref={csvInput} type="file" accept=".csv,text/csv" hidden aria-label="CSV file"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
        </div>
        {csvError && <p className="error" role="alert">{csvError}</p>}
      </section>

      <section className="panel stack">
        <h2>Autofill in every app</h2>
        <p className="muted">
          To have your phone fill passwords in all apps, copy your logins to its built-in password manager. The file is
          <strong> not encrypted</strong>: import it, then delete it for good. Later changes here are not copied over.
        </p>
        <div className="row-inline">
          <button className="btn" onClick={() => setExportTarget('apple')}>Export for Apple Passwords</button>
          <button className="btn" onClick={() => setExportTarget('google')}>Export for Google (Android)</button>
        </div>
        {exportTarget && (
          <form className="stack" onSubmit={exportLogins}>
            <p className="small">
              {exportTarget === 'apple'
                ? 'On a Mac, open Passwords and choose File > Import Passwords from File. iCloud then brings them to your iPhone.'
                : 'Open passwords.google.com, then Settings > Import.'}
            </p>
            <label className="field"><span>Master password</span>
              <input type="password" autoFocus autoComplete="current-password" value={exportPw} onChange={(e) => setExportPw(e.target.value)} required />
            </label>
            {exportError && <p className="error" role="alert">{exportError}</p>}
            <div className="row-inline">
              <button className="btn btn--primary">Download unencrypted file</button>
              <button type="button" className="btn" onClick={() => setExportTarget(null)}>Cancel</button>
            </div>
          </form>
        )}
      </section>

      <section className="panel stack">
        <h2 id="set-kit" tabIndex={-1}>Emergency Kit</h2>
        <p className="muted">A page to print, with your account details and a space to write your master password by hand. Keep it somewhere safe. To have a recovery code on it too, print it when you make the code.</p>
        <div><button className="btn" onClick={() => print()}>Print Emergency Kit</button></div>
      </section>
      <section className="kit" aria-hidden="true">
        <h1>OneVault Emergency Kit</h1>
        <p>Made on {new Date().toLocaleDateString(undefined, { dateStyle: 'long' })}</p>
        <p>Web address<br /><strong>{location.origin}</strong></p>
        <p>Email<br /><strong>{email}</strong></p>
        <p>Master password (write it by hand)</p>
        <div className="kit__line" />
        {kitCode && <p>Recovery code, to set a new master password<br /><strong className="mono">{kitCode}</strong></p>}
        <p>Keep this page with your passport or in a safe. Anyone who has it can open the vault.</p>
      </section>

      <section className="panel stack panel--danger">
        <h2>Delete account</h2>
        <p className="muted">Permanently delete your OneVault account and every item in your vault, on all devices. This cannot be undone.</p>
        <label className="field"><span>Type <strong>DELETE</strong> to confirm</span>
          <input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
        </label>
        <label className="field"><span>Master password, to delete the account</span>
          <input type="password" autoComplete="off" value={deletePw} onChange={(e) => setDeletePw(e.target.value)} />
        </label>
        <div>
          <button className="btn btn--danger" disabled={deleteText !== 'DELETE' || !deletePw || deleting}
            onClick={async () => {
              setDeleting(true);
              try { await onDeleteAccount(deletePw); } catch (err) { toast.show(err instanceof Error ? err.message : 'Delete failed'); setDeleting(false); }
            }}>
            {deleting ? 'Deleting…' : 'Delete account'}
          </button>
        </div>
      </section>
    </div>
  );
}
