import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { VaultView } from './components/VaultView';
import { ToastProvider } from './components/Toast';
import { deleteVault, loadVaultFile, saveVault, type Session } from './lib/vault';
import type { VaultData } from './lib/types';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<VaultData | null>(null);
  const [hasExisting, setHasExisting] = useState(() => loadVaultFile() !== null);
  const saveChain = useRef(Promise.resolve());

  const lock = useCallback(() => {
    setSession(null);
    setData(null);
    setHasExisting(loadVaultFile() !== null);
  }, []);

  const unlocked = (s: Session, d: VaultData) => {
    setSession(s);
    setData(d);
  };

  // Persist every change, serialised so writes never interleave.
  const update = useCallback(
    (next: VaultData) => {
      setData(next);
      if (!session) return;
      saveChain.current = saveChain.current.then(() => saveVault(session, next)).catch(console.error);
    },
    [session],
  );

  // Re-save with the new key after a master password change, after any pending writes.
  const changeSession = (s: Session) => {
    setSession(s);
    const snapshot = data;
    if (snapshot) saveChain.current = saveChain.current.then(() => saveVault(s, snapshot)).catch(console.error);
  };

  const destroy = () => {
    saveChain.current = saveChain.current.then(() => deleteVault());
    saveChain.current.then(lock);
  };

  // Auto-lock after inactivity, and when the tab has been hidden past the timeout.
  const minutes = data?.settings.autoLockMinutes ?? 0;
  useEffect(() => {
    if (!session || minutes <= 0) return;
    const ms = minutes * 60_000;
    let last = Date.now();
    const bump = () => (last = Date.now());
    const events = ['mousemove', 'keydown', 'pointerdown', 'scroll', 'touchstart'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last >= ms) lock();
    }, 5_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(timer);
    };
  }, [session, minutes, lock]);

  return (
    <ToastProvider>
      {session && data ? (
        <VaultView
          data={data}
          session={session}
          onChange={update}
          onLock={lock}
          onSessionChange={changeSession}
          onDeleted={destroy}
        />
      ) : (
        <AuthScreen hasExisting={hasExisting} onUnlocked={unlocked} />
      )}
    </ToastProvider>
  );
}
