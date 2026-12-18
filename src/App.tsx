import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { VaultView } from './components/VaultView';
import { ToastProvider } from './components/Toast';
import { ConflictError, changeAccountSecret, deleteAccount, fetchVault, pushVault, signOut } from './lib/cloud';
import { mergeVaults } from './lib/merge';
import { openWithSession, sealVault, type Session } from './lib/vault';
import type { VaultData } from './lib/types';

export type SyncStatus = 'synced' | 'saving' | 'offline';

export interface Unlocked {
  session: Session;
  data: VaultData;
  revision: number;
  email: string;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<VaultData | null>(null);
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<SyncStatus>('synced');
  const [lockMessage, setLockMessage] = useState('');

  // Refs hold the latest values for the async sync queue.
  const sessionRef = useRef<Session | null>(null);
  const dataRef = useRef<VaultData | null>(null);
  const revRef = useRef(0);
  const dirtyRef = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flushTimer = useRef<number>(undefined);

  const commitData = (d: VaultData) => {
    dataRef.current = d;
    setData(d);
  };

  const lock = useCallback((message = '') => {
    window.clearTimeout(flushTimer.current);
    sessionRef.current = null;
    dataRef.current = null;
    dirtyRef.current = false;
    setSession(null);
    setData(null);
    setLockMessage(message);
  }, []);

  /** Run tasks one at a time so reads and writes never interleave. */
  const enqueue = useCallback((task: () => Promise<void>) => {
    const next = chain.current.then(task);
    chain.current = next.catch(() => {});
    return next;
  }, []);

  /** Fetch the server copy and merge it in. Returns false if it can no longer be decrypted. */
  const pullAndMerge = useCallback(async (): Promise<boolean> => {
    const s = sessionRef.current;
    if (!s || !dataRef.current) return true;
    const remote = await fetchVault();
    if (!remote || remote.revision === revRef.current) return true;
    let remoteData: VaultData;
    try {
      remoteData = await openWithSession(s, remote.file);
    } catch {
      lock('Your master password was changed on another device. Sign in with the new password.');
      return false;
    }
    revRef.current = remote.revision;
    commitData(mergeVaults(dataRef.current, remoteData));
    return true;
  }, [lock]);

  const flush = useCallback(
    () =>
      enqueue(async () => {
        for (let attempt = 0; attempt < 5 && dirtyRef.current; attempt++) {
          const s = sessionRef.current;
          const snapshot = dataRef.current;
          if (!s || !snapshot) return;
          setStatus('saving');
          dirtyRef.current = false;
          try {
            revRef.current = await pushVault(await sealVault(s, snapshot), revRef.current);
            // Edits made while the request was in flight will loop round again.
            if (dataRef.current !== snapshot) dirtyRef.current = true;
          } catch (err) {
            dirtyRef.current = true;
            if (err instanceof ConflictError) {
              if (!(await pullAndMerge())) return;
              continue;
            }
            setStatus('offline');
            window.clearTimeout(flushTimer.current);
            flushTimer.current = window.setTimeout(() => flush(), 10_000);
            return;
          }
        }
        setStatus('synced');
      }),
    [enqueue, pullAndMerge],
  );

  const update = useCallback(
    (next: VaultData) => {
      commitData(next);
      dirtyRef.current = true;
      setStatus('saving');
      window.clearTimeout(flushTimer.current);
      flushTimer.current = window.setTimeout(() => flush(), 500);
    },
    [flush],
  );

  const unlocked = (u: Unlocked) => {
    sessionRef.current = u.session;
    revRef.current = u.revision;
    dirtyRef.current = false;
    commitData(u.data);
    setSession(u.session);
    setEmail(u.email);
    setStatus('synced');
    setLockMessage('');
  };

  // Pick up changes from other devices when the tab regains focus, and every minute.
  useEffect(() => {
    if (!session) return;
    const sync = () =>
      enqueue(async () => {
        await pullAndMerge();
      }).then(
        () => {
          if (dirtyRef.current) flush();
        },
        () => setStatus('offline'),
      );
    const onVisible = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', sync);
    const timer = window.setInterval(sync, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', sync);
      clearInterval(timer);
    };
  }, [session, enqueue, pullAndMerge, flush]);

  // Warn before closing the tab with unsaved changes.
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // Auto-lock after inactivity.
  const minutes = data?.settings.autoLockMinutes ?? 0;
  useEffect(() => {
    if (!session || minutes <= 0) return;
    const ms = minutes * 60_000;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const events = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last >= ms) {
        // Save anything pending first, then drop the key.
        flush().finally(() => lock());
      }
    }, 5_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(timer);
    };
  }, [session, minutes, lock, flush]);

  const lockNow = () => {
    flush().finally(() => lock());
  };

  const logOut = async () => {
    await flush().catch(() => {});
    await signOut();
    lock();
  };

  /** Re-key the vault and the account login together. */
  const changePassword = (newSession: Session, newPassword: string) =>
    enqueue(async () => {
      const snapshot = dataRef.current;
      if (!snapshot) return;
      await changeAccountSecret(email, newPassword);
      sessionRef.current = newSession;
      setSession(newSession);
      revRef.current = await pushVault(await sealVault(newSession, snapshot), revRef.current);
    });

  const destroy = () =>
    enqueue(async () => {
      await deleteAccount();
      lock('Your account and vault were deleted.');
    });

  return (
    <ToastProvider>
      {session && data ? (
        <VaultView
          data={data}
          session={session}
          email={email}
          status={status}
          onChange={update}
          onLock={lockNow}
          onSignOut={logOut}
          onChangePassword={changePassword}
          onDeleteAccount={destroy}
        />
      ) : (
        <AuthScreen message={lockMessage} onUnlocked={unlocked} />
      )}
    </ToastProvider>
  );
}
