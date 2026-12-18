import { useRef, useState, type FormEvent } from 'react';
import { createVault, isVaultFile, loadVaultFile, openVaultFile, saveVault, type Session, type VaultFile } from '../lib/vault';
import type { VaultData } from '../lib/types';
import { StrengthMeter } from './StrengthMeter';
import { Eye, EyeOff, Lock, Logo } from './Icons';

interface Props {
  hasExisting: boolean;
  onUnlocked: (s: Session, d: VaultData) => void;
}

const MIN_LENGTH = 10;

export function AuthScreen({ hasExisting, onUnlocked }: Props) {
  const [mode, setMode] = useState<'unlock' | 'create' | 'restore'>(hasExisting ? 'unlock' : 'create');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [backup, setBackup] = useState<VaultFile | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reset = (m: typeof mode) => {
    setMode(m);
    setPassword('');
    setConfirm('');
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'create') {
      if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
      if (password !== confirm) return setError('Passwords do not match.');
    }
    setBusy(true);
    try {
      if (mode === 'create') {
        const { session, data } = await createVault(password);
        onUnlocked(session, data);
      } else {
        const file = mode === 'restore' ? backup : loadVaultFile();
        if (!file) throw new Error('No vault found.');
        let opened;
        try {
          opened = await openVaultFile(file, password);
        } catch {
          setError('Incorrect master password.');
          return;
        }
        if (mode === 'restore') await saveVault(opened.session, opened.data);
        onUnlocked(opened.session, opened.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  };

  const pickBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!isVaultFile(parsed)) throw new Error();
      if (hasExisting && !confirm_('Restoring a backup replaces the vault stored in this browser. Continue?')) return;
      setBackup(parsed);
      reset('restore');
    } catch {
      setError('That file is not a OneVault backup.');
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const title = { unlock: 'Welcome back', create: 'Create your vault', restore: 'Restore backup' }[mode];
  const subtitle = {
    unlock: 'Enter your master password to unlock OneVault.',
    create: 'Choose a master password. It encrypts everything and is never stored or sent anywhere.',
    restore: 'Enter the master password that was used when this backup was made.',
  }[mode];

  return (
    <main className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <Logo width={40} height={40} />
          <span>OneVault</span>
        </div>
        <h1>{title}</h1>
        <p className="muted">{subtitle}</p>

        <form onSubmit={submit} className="stack">
          <label className="field">
            <span>Master password</span>
            <div className="input-group">
              <input
                type={show ? 'text' : 'password'}
                autoFocus
                autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {mode === 'create' && (
            <>
              <StrengthMeter password={password} />
              <label className="field">
                <span>Confirm master password</span>
                <input type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
              </label>
              <p className="notice">
                There is no password reset. If you forget your master password, your vault cannot be recovered.
              </p>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn--primary btn--block" disabled={busy}>
            <Lock /> {busy ? 'Working…' : mode === 'create' ? 'Create vault' : 'Unlock'}
          </button>
        </form>

        <div className="auth__links">
          {mode === 'restore' && (
            <button className="link" onClick={() => reset(hasExisting ? 'unlock' : 'create')}>Cancel restore</button>
          )}
          {mode !== 'restore' && (
            <button className="link" onClick={() => fileInput.current?.click()}>Restore from a backup file</button>
          )}
          <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => pickBackup(e.target.files?.[0])} />
        </div>
      </div>
      <p className="auth__footer muted">
        End-to-end encrypted with AES-256-GCM · keys derived with PBKDF2 (600k rounds) · data stays in this browser
      </p>
    </main>
  );
}

const confirm_ = (msg: string) => window.confirm(msg);
