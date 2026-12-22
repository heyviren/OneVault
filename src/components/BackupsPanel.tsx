import { useState, type FormEvent } from 'react';
import { changedSince, missingFrom, restoreBackup } from '../lib/backups';
import type { Cloud } from '../lib/cloud';
import type { VaultData } from '../lib/types';
import { openVaultFile, openWithSession, type Session, type VaultFile } from '../lib/vault';
import { when } from './ItemRow';
import { useToast } from './Toast';

interface Props {
  cloud: Cloud;
  data: VaultData;
  session: Session;
  onChange: (d: VaultData) => void;
}

/** Earlier versions of the vault, kept by the server on every save. */
export function BackupsPanel({ cloud, data, session, onChange }: Props) {
  const toast = useToast();
  const [list, setList] = useState<{ id: string; saved_at: string }[] | null>(null);
  const [locked, setLocked] = useState<{ id: string; file: VaultFile } | null>(null);
  const [password, setPassword] = useState('');
  const [opened, setOpened] = useState<{ id: string; data: VaultData } | null>(null);
  const [error, setError] = useState('');

  const attempt = async (work: () => Promise<void>) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const open = (id: string) =>
    attempt(async () => {
      setOpened(null);
      setLocked(null);
      const file = await cloud.getBackup(id);
      const backup = await openWithSession(session, file).catch(() => null);
      if (backup) setOpened({ id, data: backup });
      else setLocked({ id, file }); // saved before the master password was changed
    });
  const unlock = (e: FormEvent) => {
    e.preventDefault();
    attempt(async () => {
      const { data: backup } = await openVaultFile(locked!.file, password).catch(() => {
        throw new Error('That password does not open this backup.');
      });
      setPassword('');
      setOpened({ id: locked!.id, data: backup });
      setLocked(null);
    });
  };
  const restore = (everything: boolean) => {
    onChange(restoreBackup(data, opened!.data, everything));
    setOpened(null);
    toast.show('Restored from the backup');
  };

  const missing = opened ? missingFrom(data, opened.data).length : 0;
  const changed = opened ? changedSince(data, opened.data).length : 0;
  return (
    <section className="panel stack">
      <h2>Automatic backups</h2>
      <p className="muted">OneVault keeps your last 10 versions and one from each day for 30 days. They are encrypted, and neither the app nor an assistant can delete them.</p>
      {!list && <div><button className="btn" onClick={() => attempt(async () => setList(await cloud.listBackups()))}>Show backups</button></div>}
      {list?.length === 0 && <p className="muted">No backups yet. The first one is made the next time you change something.</p>}
      {list?.map((b) => (
        <div key={b.id}>
          <div className="health__row">
            <span>{when(b.saved_at)}</span>
            {opened?.id !== b.id && locked?.id !== b.id && <button className="link" onClick={() => open(b.id)}>Open</button>}
          </div>
          {locked?.id === b.id && (
            <form className="stack" onSubmit={unlock}>
              <label className="field"><span>Master password you used then</span>
                <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required />
              </label>
              <div><button className="btn">Open backup</button></div>
            </form>
          )}
          {opened?.id === b.id && (
            <div className="stack">
              <p className="small muted">{missing + changed === 0 ? 'Everything in this backup is already in your vault.' : `${missing} missing from your vault, ${changed} changed since. Changed items keep their current version in the trash.`}</p>
              <div className="row-inline">
                {missing > 0 && <button className="btn btn--primary" onClick={() => restore(false)}>Bring back {missing} missing</button>}
                {changed > 0 && <button className="btn" onClick={() => restore(true)}>Go back to this version</button>}
              </div>
            </div>
          )}
        </div>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
