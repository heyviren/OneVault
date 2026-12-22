import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Copy, Lock, Logo } from '../src/components/Icons';
import { hostOf } from '../src/lib/health';
import { cloudConfigured, openCloud } from '../src/lib/cloud';
import { matchesSite } from '../src/lib/match';
import { parseTotp, totpCode } from '../src/lib/totp';
import { openVaultFile } from '../src/lib/vault';
import { fillPage } from './fill';
import { currentSession, lockSession, openSession, type FillLogin, type OpenVault } from './session';
import './popup.css';

const EMAIL_KEY = 'email';

function Unlock({ onOpen }: { onOpen: (v: OpenVault) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    chrome.storage.local.get(EMAIL_KEY).then((s) => typeof s[EMAIL_KEY] === 'string' && setEmail(s[EMAIL_KEY]));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const cloud = openCloud(email, { persist: false });
      await cloud.signIn(password);
      const remote = await cloud.fetchVault();
      if (!remote) throw new Error('This account has no vault yet. Open OneVault once to create it.');
      const { data } = await openVaultFile(remote.file, password).catch(() => {
        throw new Error('The vault could not be decrypted with this password.');
      });
      await cloud.signOut();
      await chrome.storage.local.set({ [EMAIL_KEY]: email });
      onOpen(await openSession(email, data));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setPassword('');
      setBusy(false);
    }
  };

  if (!cloudConfigured) return <p className="error">Build the extension with your Supabase settings (see README).</p>;
  return (
    <form onSubmit={submit}>
      <label>Email<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Master password<input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock'}</button>
    </form>
  );
}

function Logins({ vault }: { vault: OpenVault }) {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null));
  }, []);

  const pageUrl = tab?.url ?? '';
  const q = query.trim().toLowerCase();
  const matching = vault.logins.filter((l) => matchesSite(l.url, pageUrl));
  const shown = q ? vault.logins.filter((l) => `${l.title} ${l.username} ${l.url}`.toLowerCase().includes(q)) : matching;

  const fill = async (login: FillLogin, code = '') => {
    // Checked again here, so a search result for another site can never be filled into this one.
    if (!tab?.id || !matchesSite(login.url, pageUrl)) return;
    try {
      const [run] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: fillPage,
        args: [new URL(pageUrl).origin, login.username, login.password, code],
      });
      if (run?.result === 'filled') window.close();
      setMessage(run?.result === 'moved' ? 'The page changed. Open this again.' : 'No sign-in fields found on this page.');
    } catch {
      setMessage('This page does not allow autofill.');
    }
  };

  const codeFor = async (login: FillLogin) => {
    const config = parseTotp(login.totp);
    return config ? totpCode(config) : '';
  };

  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    setMessage(`${what} copied`);
  };

  return (
    <>
      <input type="search" placeholder="Search logins" aria-label="Search logins" value={query} onChange={(e) => setQuery(e.target.value)} />
      {message && <p role="status">{message}</p>}
      {shown.length === 0 && <p className="muted">{q ? 'No matching logins.' : `No login saved for ${hostOf(pageUrl) || 'this page'}.`}</p>}
      <ul>
        {shown.map((l) => {
          const here = matching.includes(l);
          return (
            <li key={l.id}>
              <div className="login"><strong>{l.title}</strong><span className="muted">{l.username || hostOf(l.url)}</span></div>
              {here && <button className="primary" onClick={() => fill(l)}>Fill</button>}
              {here && l.totp && <button onClick={async () => fill(l, await codeFor(l))}>Code</button>}
              {!here && <button onClick={() => copy(l.password, 'Password')} aria-label={`Copy password for ${l.title}`} title="Copy password"><Copy /></button>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Popup() {
  const [vault, setVault] = useState<OpenVault | null | undefined>(undefined);
  useEffect(() => { currentSession().then(setVault); }, []);
  return (
    <main>
      <header>
        <Logo width={24} height={24} /> <strong>OneVault</strong>
        {vault && <button onClick={() => lockSession().then(() => setVault(null))} aria-label="Lock" title="Lock"><Lock /></button>}
      </header>
      {vault === null && <Unlock onOpen={setVault} />}
      {vault && <Logins vault={vault} />}
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><Popup /></StrictMode>);
