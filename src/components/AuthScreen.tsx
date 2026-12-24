import { useEffect, useRef, useState, type FormEvent } from 'react';
import { listUsers, normalizeEmail } from '../lib/accounts';
import { biometricEnabled, biometricError, biometricName, disableBiometric, unlockWithBiometric } from '../lib/biometric';
import { cloudConfigured, openCloud } from '../lib/cloud';
import { resetPassword, openRecoveryCode as openCode, type Recovery } from '../lib/recovery';
import { unlockVault, type Unlocked } from '../lib/unlock';
import { Avatar } from './Avatar';
import { Orbits } from './Orbits';
import { Scene } from './Scene';
import { StrengthMeter } from './StrengthMeter';
import { Eye, EyeOff, Face, Lock, Logo, Plus } from './Icons';

interface Props {
  message: string;
  /** Open straight on the form for a new user. */
  adding: boolean;
  onUnlocked: (u: Unlocked) => void;
  onForget: (email: string) => Promise<void>;
}

const MIN_LENGTH = 10;
type Mode = 'choose' | 'unlock' | 'signin' | 'signup' | 'confirm' | 'recover';

export function AuthScreen({ message, adding, onUnlocked, onForget }: Props) {
  const [users, setUsers] = useState(listUsers);
  const [mode, setMode] = useState<Mode>(() => (adding ? 'signup' : users.length > 1 ? 'choose' : users.length === 1 ? 'unlock' : 'signin'));
  const [email, setEmail] = useState(() => (!adding && users.length === 1 ? users[0] : ''));
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const switchMode = (m: Mode, forEmail = email) => {
    setMode(m);
    setEmail(forEmail);
    setPassword('');
    setConfirm('');
    setShow(false);
    setCode('');
    setRecovery(null);
    setError('');
  };

  const run = async (task: () => Promise<void>) => {
    setError('');
    setBusy(true);
    try {
      await task();
    } catch (err) {
      if (alive.current) setError(biometricError(err));
    } finally {
      if (alive.current) {
        setBusy(false);
        setPassword('');
        setConfirm('');
      }
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'signup') {
      if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
      if (password !== confirm) return setError('Passwords do not match.');
    }
    run(async () => {
      const cloud = openCloud(email);
      if (mode === 'signup' && (await cloud.signUp(password)).needsConfirmation) return switchMode('confirm');
      onUnlocked(await unlockVault(email, password, cloud));
    });
  };

  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    if (!recovery) return run(async () => setRecovery(await openCode(code)));
    if (password.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
    if (password !== confirm) return setError('Passwords do not match.');
    run(async () => {
      const cloud = await resetPassword(recovery, password);
      onUnlocked(await unlockVault(recovery.access.email, password, cloud));
    });
  };

  const useBiometric = () =>
    run(async () => {
      const saved = await unlockWithBiometric(email);
      try {
        onUnlocked(await unlockVault(email, saved));
      } catch (err) {
        if (err instanceof Error && /^Incorrect/.test(err.message)) {
          disableBiometric(email);
          throw new Error(`Your master password has changed. Enter the new one, then turn ${biometricName()} on again in Settings.`);
        }
        throw err;
      }
    });

  const forget = async (target: string) => {
    await onForget(target);
    const left = listUsers();
    setUsers(left);
    switchMode(left.length ? 'choose' : 'signin', '');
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

  const title = { choose: "Who's using OneVault?", unlock: 'Unlock your vault', signin: 'Welcome back', signup: users.length ? 'Add a user' : 'Create your vault', confirm: 'Check your email', recover: recovery ? 'Set a new master password' : 'Forgot your master password?' }[mode];

  return (
    <main className={`auth ${busy ? 'auth--busy' : ''}`}>
      <Orbits />
      <Scene name="lock" />
      <div className="auth__card" key={mode}>
        <div className="auth__brand">
          <Logo width={40} height={40} />
          <span>OneVault</span>
        </div>
        <h1>{title}</h1>
        {message && mode !== 'confirm' && <p className="notice">{message}</p>}

        {mode === 'confirm' && (
          <>
            <p className="muted">
              We sent a confirmation link to <strong>{email}</strong>. Open it, then come back here and sign in with your master password.
            </p>
            <button className="btn btn--primary btn--block" onClick={() => switchMode('signin')}>Go to sign in</button>
          </>
        )}

        {mode === 'choose' && (
          <>
            <ul className="users">
              {users.map((u) => (
                <li key={u}>
                  <button className="users__item" onClick={() => switchMode('unlock', u)}><Avatar email={u} /> <span>{u}</span></button>
                </li>
              ))}
            </ul>
            <button className="btn btn--block" onClick={() => switchMode('signup', '')}><Plus /> Add user</button>
          </>
        )}

        {mode === 'recover' && (
          <>
            <form onSubmit={submitCode} className="stack">
              {recovery ? (
                <>
                  <p className="muted">Your code works. Choose a new master password for <strong>{recovery.access.email}</strong>.</p>
                  <input type="email" autoComplete="username" value={recovery.access.email} readOnly hidden />
                  <label className="field">
                    <span>New master password</span>
                    <div className="input-group">
                      <input type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} required />
                      <button type="button" className="icon-btn" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff /> : <Eye />}</button>
                    </div>
                  </label>
                  <StrengthMeter password={password} />
                  <label className="field">
                    <span>Confirm new master password</span>
                    <input type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
                  </label>
                </>
              ) : (
                <>
                  <p className="muted">Enter the recovery code you printed or wrote down. You can then set a new master password.</p>
                  <label className="field">
                    <span>Recovery code</span>
                    <textarea className="mono" rows={2} autoFocus autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} required />
                  </label>
                </>
              )}
              {error && <p className="error" role="alert">{error}</p>}
              <button className="btn btn--primary btn--block" disabled={busy}><Lock /> {busy ? 'Working…' : recovery ? 'Save and open my vault' : 'Continue'}</button>
            </form>
            {!recovery && <p className="small muted">No code? Nobody can reset your password for you. If Face ID, a fingerprint or Windows Hello still opens OneVault on one of your devices, use that and copy out what you need. Someone you gave emergency access can also read your vault.</p>}
            <div className="auth__links"><button className="link" onClick={() => switchMode(users.length > 1 ? 'choose' : users.length ? 'unlock' : 'signin', users.length === 1 ? users[0] : '')}>Back</button></div>
          </>
        )}

        {(mode === 'unlock' || mode === 'signin' || mode === 'signup') && (
          <>
            <p className="muted">
              {mode === 'signup'
                ? users.length
                  ? 'Each user has their own email, master password and vault. Nothing is shared between users.'
                  : 'Your master password encrypts everything on this device before it is synced. It is never sent to our servers.'
                : mode === 'unlock' ? '' : 'Sign in with your email and master password.'}
            </p>

            {mode === 'unlock' && (
              <div className="account-chip">
                <Avatar email={email} /> <span className="account-chip__email">{email}</span>
              </div>
            )}

            {mode === 'unlock' && biometricEnabled(email) && (
              <button type="button" className="btn btn--primary btn--block" onClick={useBiometric} disabled={busy}>
                <Face /> Unlock with {biometricName()}
              </button>
            )}

            <form onSubmit={submit} className="stack">
              {mode === 'unlock' ? (
                <input type="email" autoComplete="username" value={email} readOnly hidden />
              ) : (
                <label className="field">
                  <span>Email</span>
                  <input type="email" autoComplete="username" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
                </label>
              )}
              <label className="field">
                <span>Master password</span>
                <div className="input-group">
                  <input
                    type={show ? 'text' : 'password'}
                    autoFocus={mode === 'unlock' && !biometricEnabled(email)}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    autoCapitalize="none"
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
                    <input type={show ? 'text' : 'password'} autoComplete="new-password" autoCapitalize="none" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
                  </label>
                  <p className="notice">Nobody can reset this password for you. Once you are in, make a recovery code in Settings, in case you forget it.</p>
                </>
              )}
              {error && <p className="error" role="alert">{error}</p>}
              <button className={`btn btn--block ${mode === 'unlock' && biometricEnabled(email) ? '' : 'btn--primary'}`} disabled={busy}>
                <Lock /> {busy ? 'Working…' : mode === 'signup' ? 'Create account' : 'Unlock'}
              </button>
            </form>

            <div className="auth__links">
              {mode !== 'signup' && <button className="link" onClick={() => switchMode('recover')}>Forgot your master password?</button>}
              {mode === 'unlock' && (
                <>
                  <button className="link" onClick={() => switchMode(users.length > 1 ? 'choose' : 'signup', '')}>{users.length > 1 ? 'Switch user' : 'Add user'}</button>
                  <button className="link" onClick={() => forget(normalizeEmail(email))}>Remove from this device</button>
                </>
              )}
              {mode === 'signin' && <span className="muted">New here? <button className="link" onClick={() => switchMode('signup')}>Create an account</button></span>}
              {mode === 'signup' && <span className="muted">Have an account? <button className="link" onClick={() => switchMode('signin')}>Sign in</button></span>}
              {mode !== 'unlock' && users.length > 0 && <button className="link" onClick={() => switchMode('choose', '')}>Back to users</button>}
            </div>
          </>
        )}
      </div>
      <p className="auth__footer muted">End-to-end encrypted on your device. The server only ever stores ciphertext.</p>
    </main>
  );
}
