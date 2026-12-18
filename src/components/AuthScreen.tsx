import { useEffect, useState, type FormEvent } from 'react';
import type { Unlocked } from '../App';
import { cloudConfigured, currentEmail, fetchVault, pushVault, signIn, signOut, signUp } from '../lib/cloud';
import { emptyVault, newSession, openVaultFile, sealVault } from '../lib/vault';
import { StrengthMeter } from './StrengthMeter';
import { Eye, EyeOff, Lock, Logo } from './Icons';

interface Props {
  message: string;
  onUnlocked: (u: Unlocked) => void;
}

const MIN_LENGTH = 10;

/** After authenticating, load the user's vault, or create an empty one on first sign-in. */
async function loadOrCreateVault(email: string, password: string): Promise<Unlocked> {
  const remote = await fetchVault();
  if (remote) {
    const { session, data } = await openVaultFile(remote.file, password).catch(() => {
      throw new Error('Signed in, but the vault could not be decrypted with this password.');
    });
    return { session, data, revision: remote.revision, email };
  }
  const session = await newSession(password);
  const data = emptyVault();
  const revision = await pushVault(await sealVault(session, data), 0);
  return { session, data, revision, email };
}

export function AuthScreen({ message, onUnlocked }: Props) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'confirm'>('signin');
  const [knownEmail, setKnownEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    currentEmail().then((e) => {
      if (e) {
        setKnownEmail(e);
        setEmail(e);
      }
    });
  }, []);

  const switchMode = (m: typeof mode) => {
    setMode(m);
    setPassword('');
    setConfirm('');
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'signup') {
      if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
      if (password !== confirm) return setError('Passwords do not match.');
    }
    setBusy(true);
    try {
      if (mode === 'signup') {
        const { needsConfirmation } = await signUp(email, password);
        if (needsConfirmation) {
          switchMode('confirm');
          return;
        }
      } else {
        await signIn(email, password);
      }
      onUnlocked(await loadOrCreateVault(email.trim(), password));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
      setPassword('');
      setConfirm('');
    }
  };

  const forget = async () => {
    await signOut();
    setKnownEmail(null);
    setEmail('');
  };

  if (!cloudConfigured) {
    return (
      <main className="auth">
        <div className="auth__card">
          <h1>Setup needed</h1>
          <p className="muted">
            Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> (see <code>.env.example</code>).
          </p>
        </div>
      </main>
    );
  }

  const unlockMode = mode === 'signin' && knownEmail;
  const title = mode === 'confirm' ? 'Check your email' : mode === 'signup' ? 'Create your vault' : unlockMode ? 'Unlock your vault' : 'Welcome back';

  return (
    <main className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <Logo width={40} height={40} />
          <span>OneVault</span>
        </div>
        <h1>{title}</h1>

        {mode === 'confirm' ? (
          <>
            <p className="muted">
              We sent a confirmation link to <strong>{email}</strong>. Open it, then come back here and sign in with your master password.
            </p>
            <button className="btn btn--primary btn--block" onClick={() => switchMode('signin')}>Go to sign in</button>
          </>
        ) : (
          <>
            <p className="muted">
              {mode === 'signup'
                ? 'Your master password encrypts everything on this device before it is synced. It is never sent to our servers.'
                : unlockMode
                  ? 'Enter your master password to unlock.'
                  : 'Sign in with your email and master password.'}
            </p>
            {message && <p className="notice">{message}</p>}

            <form onSubmit={submit} className="stack">
              {unlockMode ? (
                <div className="account-chip">
                  <span>{knownEmail}</span>
                  <button type="button" className="link" onClick={forget}>Not you?</button>
                </div>
              ) : (
                <label className="field">
                  <span>Email</span>
                  <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
                </label>
              )}
              <label className="field">
                <span>Master password</span>
                <div className="input-group">
                  <input
                    type={show ? 'text' : 'password'}
                    autoFocus={!!unlockMode}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>
                    {show ? <EyeOff /> : <Eye />}
                  </button>
                </div>
              </label>
              {mode === 'signup' && (
                <>
                  <StrengthMeter password={password} />
                  <label className="field">
                    <span>Confirm master password</span>
                    <input type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
                  </label>
                  <p className="notice">There is no password reset. If you forget your master password, your vault cannot be recovered.</p>
                </>
              )}
              {error && <p className="error" role="alert">{error}</p>}
              <button className="btn btn--primary btn--block" disabled={busy}>
                <Lock /> {busy ? 'Working…' : mode === 'signup' ? 'Create account' : 'Unlock'}
              </button>
            </form>

            <div className="auth__links">
              {mode === 'signin' ? (
                <span className="muted">New here? <button className="link" onClick={() => { forget(); switchMode('signup'); }}>Create an account</button></span>
              ) : (
                <span className="muted">Have an account? <button className="link" onClick={() => switchMode('signin')}>Sign in</button></span>
              )}
            </div>
          </>
        )}
      </div>
      <p className="auth__footer muted">
        End-to-end encrypted with AES-256-GCM · synced with Supabase · the server only ever stores ciphertext
      </p>
    </main>
  );
}
