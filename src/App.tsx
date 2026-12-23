import { useCallback, useEffect, useRef, useState } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { VaultView } from './components/VaultView';
import { ToastProvider } from './components/Toast';
import { forgetUser } from './lib/accounts';
import { disableBiometric } from './lib/biometric';
import { entryFromDrop, type AssistantItem } from './lib/assistant';
import { receiveDrops } from './lib/expenses';
import { ConflictError, openCloud, type Cloud } from './lib/cloud';
import { newDropKey, openNote, type DropKey } from './lib/dropbox';
import { wrapVaultKey } from './lib/emergency';
import { accessFor, carryRecovery } from './lib/recovery';
import { purgeTrash } from './lib/entries';
import { forgetImages } from './lib/images';
import { clearCache, clearPending, saveCache, savePending } from './lib/localVault';
import { mergeVaults } from './lib/merge';
import { lockNote, notesKey, unlockNote } from './lib/noteKey';
import { applyAssistantChange, planNoteSync } from './lib/noteSync';
import { refreshPush, turnOffPush } from './lib/push';
import type { Unlocked } from './lib/unlock';
import { openWithSession, sealVault, type Session } from './lib/vault';
import type { VaultData } from './lib/types';

export type SyncStatus = 'synced' | 'saving' | 'offline';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<VaultData | null>(null);
  const [email, setEmail] = useState('');
  const emailRef = useRef('');
  const cloudRef = useRef<Cloud | null>(null);
  const [adding, setAdding] = useState(false);
  const [status, setStatus] = useState<SyncStatus>('synced');
  const [lockMessage, setLockMessage] = useState('');

  // Refs hold the latest values for the async sync queue.
  const sessionRef = useRef<Session | null>(null);
  const dataRef = useRef<VaultData | null>(null);
  const revRef = useRef(0);
  const dirtyRef = useRef(false);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const flushTimer = useRef<number>(undefined);
  const dirtySince = useRef(0);

  const commitData = (d: VaultData) => {
    dataRef.current = d;
    setData(d);
  };

  const lock = useCallback((message = '') => {
    window.clearTimeout(flushTimer.current);
    sessionRef.current = null;
    cloudRef.current = null;
    forgetImages();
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
    const cloud = cloudRef.current;
    if (!s || !cloud) return true;
    const remote = await cloud.fetchVault();
    if (sessionRef.current !== s) return false; // locked, or another user unlocked, meanwhile
    if (!remote || remote.revision === revRef.current) return true;
    let remoteData: VaultData;
    try {
      remoteData = await openWithSession(s, remote.file);
    } catch {
      if (sessionRef.current !== s) return false;
      disableBiometric(emailRef.current);
      lock('Your master password was changed on another device. Sign in with the new password.');
      return false;
    }
    if (sessionRef.current !== s || !dataRef.current) return false;
    revRef.current = remote.revision;
    commitData(mergeVaults(dataRef.current, remoteData));
    await saveCache(emailRef.current, remote);
    return true;
  }, [lock]);

  /** Set below; the queue and the note sync call each other. */
  const syncNotesRef = useRef<() => Promise<void>>(async () => {});

  const flush = useCallback(
    () =>
      enqueue(async () => {
        for (let attempt = 0; attempt < 5 && dirtyRef.current; attempt++) {
          const s = sessionRef.current;
          const snapshot = dataRef.current;
          const cloud = cloudRef.current;
          const owner = emailRef.current;
          if (!s || !snapshot || !cloud) return;
          setStatus('saving');
          dirtyRef.current = false;
          try {
            const file = await sealVault(s, snapshot);
            const revision = await cloud.pushVault(file, revRef.current);
            await saveCache(owner, { file, revision });
            if (sessionRef.current !== s) return;
            revRef.current = revision;
            // Edits made while the request was in flight will loop round again.
            if (dataRef.current !== snapshot) dirtyRef.current = true;
            else await clearPending(owner);
          } catch (err) {
            if (sessionRef.current !== s) return;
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
        await syncNotesRef.current().catch(() => {});
      }),
    [enqueue, pullAndMerge],
  );

  const update = useCallback(
    (next: VaultData, typing = false) => {
      if (!sessionRef.current) return; // locked meanwhile
      commitData(next);
      if (!dirtyRef.current) dirtySince.current = Date.now();
      dirtyRef.current = true;
      setStatus('saving');
      window.clearTimeout(flushTimer.current);
      // While someone types, save every few seconds instead of after every pause.
      const wait = typing ? Math.max(0, Math.min(5_000, dirtySince.current + 20_000 - Date.now())) : 500;
      flushTimer.current = window.setTimeout(() => flush(), wait);
    },
    [flush],
  );

  /**
   * Move notes and expenses delivered by assistants into the vault. A delivery is only deleted from the server on a
   * later pass, once the vault that contains it has been saved there. Must run inside the queue.
   */
  const collectDrops = useCallback(async () => {
    const s = sessionRef.current;
    const cloud = cloudRef.current;
    if (!s || !cloud || !dataRef.current?.dropKeys?.length) return;
    const drops = await cloud.listDrops();
    if (sessionRef.current !== s || !dataRef.current) return;
    const has = (id: string, d: VaultData) => id in d.deleted || d.entries.some((e) => e.id === id);

    const saved = dirtyRef.current ? [] : drops.filter((d) => has(d.id, dataRef.current!)).map((d) => d.id);
    if (saved.length) await cloud.deleteDrops(saved);

    const keys = dataRef.current?.dropKeys ?? [];
    const opened = await Promise.all(drops.filter((d) => !saved.includes(d.id)).map(async (d) => ({ id: d.id, note: await openNote(keys, d.sealed) })));
    if (sessionRef.current !== s || !dataRef.current) return;
    const now = dataRef.current; // may have been edited while the deliveries were being opened
    const next = receiveDrops(now, opened);
    if (next !== now) update(next);
  }, [update]);

  /**
   * When the user shares notes with assistants, keep the shared copies and the vault in step. Runs inside
   * the queue and only once the vault is saved, so the copies never get ahead of it.
   */
  syncNotesRef.current = async () => {
    const s = sessionRef.current;
    const cloud = cloudRef.current;
    const start = dataRef.current;
    const dropKey = start?.dropKeys?.[0];
    if (!s || !cloud || !start?.settings.shareNotes || !dropKey || dirtyRef.current) return;
    const key = await notesKey(dropKey);
    const plan = planNoteSync(start, await cloud.listSharedNotes());
    const stillHere = () => sessionRef.current === s && !!dataRef.current?.settings.shareNotes;

    for (const row of plan.pull) {
      const stored = await cloud.getSharedNote(row.id);
      if (!stored || Number(stored.edited_at) !== row.edited_at) continue; // changed again; next time
      const note = row.deleted ? null : await unlockNote(key, row.id, stored).catch(() => undefined);
      if (note === undefined) {
        plan.erase.push(row.id); // unreadable: replaced by the vault's version next time
        continue;
      }
      if (!stillHere()) return;
      const now = dataRef.current!;
      const next = applyAssistantChange(now, row, note);
      if (next !== now) update(next);
    }
    for (const { note, replaces } of plan.push) {
      const locked = await lockNote(key, { id: note.id, title: note.title, body: note.notes });
      if (!stillHere()) return;
      await cloud.putSharedNote(note.id, locked, note.updatedAt, replaces);
    }
    for (let i = 0; i < plan.erase.length; i += 50) {
      if (!stillHere()) return;
      await cloud.eraseSharedNotes(plan.erase.slice(i, i + 50));
    }
  };

  const setNoteSharing = async (on: boolean) => {
    const cloud = cloudRef.current;
    if (!cloud) return;
    if (on) await enableDrops();
    else await cloud.setNoteSharing(false); // cut access first
    const now = dataRef.current;
    if (!now) return;
    update({ ...now, settings: { ...now.settings, shareNotes: on, updatedAt: Date.now() } });
    await flush();
    if (on) {
      if (dirtyRef.current) throw new Error('Connect to the internet and try again.');
      await cloud.setNoteSharing(true);
    } else await enqueue(() => cloud.eraseSharedNotes());
  };

  /** Create the delivery key if needed. It must be safely in the synced vault before anyone can seal to it. */
  const enableDrops = async (): Promise<DropKey> => {
    if (!dataRef.current) throw new Error('The vault is locked.');
    if (!dataRef.current.dropKeys?.length) {
      const key = await newDropKey();
      if (!dataRef.current) throw new Error('The vault is locked.');
      update({ ...dataRef.current, dropKeys: [key] });
    }
    await flush();
    const key = dataRef.current?.dropKeys?.[0];
    if (dirtyRef.current || !key || !cloudRef.current) throw new Error('Connect to the internet and try again.');
    await cloudRef.current.publishDropKey(key.publicKey);
    return key;
  };

  /** Move a shared note into the vault. The readable copy is erased only once the vault is saved. */
  const moveToVault = async (item: AssistantItem) => {
    const cloud = cloudRef.current;
    const now = dataRef.current;
    if (!cloud || !now) return;
    if (!now.entries.some((e) => e.id === item.id)) {
      const entry = entryFromDrop(item.id, { title: item.title, body: item.body, from: item.changed_by ?? '' });
      update({ ...now, entries: [...now.entries, entry] });
    }
    await flush();
    if (dirtyRef.current) throw new Error('The note is in your vault but has not synced yet. Connect to the internet and move it again.');
    await cloud.updateAssistantItem(item.id, { deleted_at: new Date().toISOString() });
    await cloud.eraseAssistantItems([item.id]);
  };

  /**
   * Try to sync before the key is dropped. Edits that can't reach the server (e.g. offline) are kept on this
   * device, encrypted, and merged back in at the next unlock. Returns a message for the lock screen.
   */
  const settle = useCallback(async (): Promise<string> => {
    try {
      await flush();
    } catch {
      // Handled below: the vault is still marked dirty.
    }
    if (dirtyRef.current && sessionRef.current && dataRef.current) {
      savePending(emailRef.current, await sealVault(sessionRef.current, dataRef.current));
      return 'Your latest changes could not sync, so they are saved (encrypted) on this device. They will sync when you unlock here again.';
    }
    return '';
  }, [flush]);

  const saveAndLock = useCallback(async () => {
    const message = await settle();
    if (sessionRef.current) lock(message);
  }, [settle, lock]);

  const unlocked = (u: Unlocked) => {
    sessionRef.current = u.session;
    cloudRef.current = u.cloud;
    revRef.current = u.revision;
    dirtyRef.current = false;
    emailRef.current = u.email;
    const cleaned = purgeTrash(u.data);
    commitData(u.data);
    setSession(u.session);
    setEmail(u.email);
    setAdding(false);
    setStatus(u.offline ? 'offline' : 'synced');
    setLockMessage('');
    if (u.unsaved || cleaned !== u.data) update(cleaned);
    if (!u.offline) u.cloud.tidyImages(new Set(cleaned.entries.flatMap((e) => e.images.map((i) => i.id)))).catch(() => {});
    if (!u.offline) refreshPush(u.cloud, u.email);
    if (!u.offline) enqueue(() => collectDrops().then(() => syncNotesRef.current())).catch(() => {});
  };

  // Pick up changes from other devices when the tab regains focus, and every minute.
  useEffect(() => {
    if (!session) return;
    const sync = () =>
      enqueue(async () => {
        if (!(await pullAndMerge())) return;
        await collectDrops().catch(() => {});
        await syncNotesRef.current().catch(() => {});
      }).then(
        () => {
          if (dirtyRef.current) flush();
          else setStatus('synced');
        },
        () => setStatus('offline'),
      );
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
      else if (dirtyRef.current) flush(); // phones may close the app at any time
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', sync);
    const timer = window.setInterval(sync, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', sync);
      clearInterval(timer);
    };
  }, [session, enqueue, pullAndMerge, collectDrops, flush]);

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
        saveAndLock();
      }
    }, 5_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      clearInterval(timer);
    };
  }, [session, minutes, saveAndLock]);

  /** Take a user off this device: session, offline copy and biometric unlock. Their account is not affected. */
  const forget = async (target: string, cloud = openCloud(target)) => {
    await turnOffPush(cloud, target);
    await cloud.signOut();
    await clearCache(target);
    disableBiometric(target);
    forgetUser(target);
  };

  const logOut = async () => {
    const cloud = cloudRef.current;
    if (!cloud) return;
    const message = await settle();
    await forget(emailRef.current, cloud);
    lock(message);
  };

  const addUser = async () => {
    setAdding(true);
    await saveAndLock();
  };

  /** Re-key the vault and the account login together. */
  const changePassword = (newSession: Session, newPassword: string, currentPassword: string) =>
    enqueue(async () => {
      // Get up to date with the old key first; the server copy can't be merged once the key changes.
      const cloud = cloudRef.current;
      if (!cloud || !(await pullAndMerge()) || !dataRef.current) return;
      const { recovery } = dataRef.current.settings;
      const oldKdf = sessionRef.current!.kdf;
      const finishRecovery = recovery && !recovery.off
        ? await carryRecovery(cloud, recovery, await accessFor(email, currentPassword, oldKdf), await accessFor(email, newPassword, newSession.kdf), oldKdf.salt, newSession.kdf.salt)
        : null;
      await cloud.changeSecret(newPassword);
      for (let attempt = 0; ; attempt++) {
        const snapshot: VaultData = dataRef.current;
        try {
          const file = await sealVault(newSession, snapshot);
          revRef.current = await cloud.pushVault(file, revRef.current);
          await saveCache(email, { file, revision: revRef.current });
          await finishRecovery?.(); // before the screen updates, so Settings sees the finished state
          disableBiometric(email); // it holds the old password
          sessionRef.current = newSession;
          setSession(newSession);
          if (dataRef.current === snapshot) await clearPending(email);
          else dirtyRef.current = true;
          // Keep emergency links working. If one fails, Settings and the vault list say so.
          for (const contact of snapshot.emergency ?? []) {
            await wrapVaultKey(contact, newPassword, newSession.kdf).then((w) => cloud.rewrapEmergencyKey(contact.id, w, newSession.kdf.salt)).catch(() => {});
          }
          return;
        } catch (err) {
          if (err instanceof ConflictError && attempt < 3 && (await pullAndMerge())) continue;
          // The stored vault still uses the old password, so the login must too.
          await cloud.changeSecret(currentPassword);
          throw err;
        }
      }
    }).then(() => {
      if (dirtyRef.current) flush();
    });

  const destroy = (password: string) =>
    enqueue(async () => {
      const cloud = cloudRef.current;
      if (!cloud) return;
      await cloud.deleteAccount(password);
      dirtyRef.current = false;
      await clearPending(email);
      await forget(email, cloud);
      lock('Your account and vault were deleted.');
    });

  return (
    <ToastProvider>
      {session && data && cloudRef.current ? (
        <VaultView
          key={email}
          cloud={cloudRef.current}
          data={data}
          session={session}
          email={email}
          status={status}
          onChange={update}
          onLock={saveAndLock}
          onSignOut={logOut}
          onAddUser={addUser}
          onEnableDrops={enableDrops}
          onMoveToVault={moveToVault}
          onShareNotes={setNoteSharing}
          onChangePassword={changePassword}
          onDeleteAccount={destroy}
        />
      ) : (
        <AuthScreen key={adding ? 'add' : 'unlock'} adding={adding} message={lockMessage} onUnlocked={unlocked} onForget={forget} />
      )}
    </ToastProvider>
  );
}
