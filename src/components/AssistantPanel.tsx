import { useEffect, useState, type ReactNode } from 'react';
import { newLinkToken, type AssistantItem, type LinkPermission } from '../lib/assistant';
import type { DropKey } from '../lib/dropbox';
import { wrapNotesKey } from '../lib/noteKey';
import type { SharedList } from '../lib/useAssistantItems';
import { Copy } from './Icons';
import { ItemForm, blankItem } from './ItemForm';
import { ItemRow, when } from './ItemRow';
import { useToast } from './Toast';

type Provider = 'Claude' | 'ChatGPT' | 'Other';
const PROVIDERS: Provider[] = ['Claude', 'ChatGPT', 'Other'];
const STEPS: Record<Provider, string> = {
  Claude: 'In Claude, open Settings > Connectors and add a custom connector. Paste this link and choose no sign-in. Duet uses the connectors on your Claude account.',
  ChatGPT: 'In ChatGPT on the web, open Settings > Apps (or Plugins) and add a custom MCP server. Paste this link and choose no authentication. Some plans need Developer mode, and some do not allow it.',
  Other: 'Add this link as a remote MCP server, with no sign-in.',
};
const PERMISSIONS: [LinkPermission, string][] = [['can_add', 'Create'], ['can_edit', 'Edit'], ['can_delete', 'Delete']];

interface Props {
  list: SharedList;
  /** Make sure private notes can be delivered to this vault. */
  onEnableDrops: () => Promise<DropKey>;
  notesShared: boolean;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
  onMoveToVault: (item: AssistantItem) => Promise<void>;
  tab: 'chat' | 'list';
  onTab: (tab: 'chat' | 'list') => void;
  chat: ReactNode;
}

export function AssistantPanel({ list, onEnableDrops, onMoveToVault, notesShared, onOpenSettings, onOpenTrash, tab, onTab, chat }: Props) {
  const toast = useToast();
  const { cloud, items, links, reload } = list;
  useEffect(() => { reload(); }, [reload]);

  // --- connected assistants
  const [provider, setProvider] = useState<Provider>('Claude');
  const [created, setCreated] = useState<{ url: string; provider: Provider } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const connect = async () => {
    setLinkError('');
    setConnecting(true);
    try {
      const key = await onEnableDrops();
      const { token, hash } = await newLinkToken();
      await cloud.addAssistantLink(provider === 'Other' ? 'Assistant' : provider, hash, await wrapNotesKey(token, key));
      setCreated({ url: `${window.location.origin}/mcp/${token}`, provider });
    } catch (err) {
      setLinkError((err as Error).message);
    }
    setConnecting(false);
    reload();
  };

  const disconnect = async (id: string) => {
    setLinkError('');
    try {
      await cloud.removeAssistantLink(id);
      setCreated(null);
      toast.show('Disconnected');
    } catch (err) {
      setLinkError((err as Error).message);
    }
    setConfirmId(null);
    reload();
  };

  const active = (items ?? []).filter((i) => !i.deleted_at);
  const removed = (items ?? []).filter((i) => i.deleted_at).length;

  const top = (
    <>
      <h1>Assistant</h1>
      <div className="segments">
        <button className={tab === 'chat' ? 'active' : ''} aria-pressed={tab === 'chat'} onClick={() => onTab('chat')}>Chat</button>
        <button className={tab === 'list' ? 'active' : ''} aria-pressed={tab === 'list'} onClick={() => onTab('list')}>Reminders and links</button>
      </div>
    </>
  );
  if (tab === 'chat') return <div className="page__inner">{top}{chat}</div>;

  return (
    <div className="page__inner">
      {top}
      <p className="notice">
        Notes, expenses and subscriptions you ask Claude or ChatGPT to save go straight into your encrypted vault. They can add expenses and subscriptions but never read them. This page holds reminders and shared notes, which assistants can read and change. They are not end-to-end encrypted, so don't put passwords or card numbers here.
      </p>

      {list.error && <p className="error" role="alert">{list.error}</p>}

      {active.length > 0 && (
        <section className="panel" aria-label="Reminders and shared notes">
          {active.map((item) => <ItemRow key={item.id} item={item} list={list} onMoveToVault={onMoveToVault} />)}
        </section>
      )}
      {items && active.length === 0 && <p className="muted">No reminders or shared notes yet.</p>}

      <section className="panel stack">
        <h2>Add</h2>
        <ItemForm initial={blankItem()} isNew allowNote links={links} onSave={(d) => list.change(() => cloud.addAssistantItem(d))} />
      </section>

      {removed > 0 && <p className="small muted">{removed} in the trash. <button className="link" onClick={onOpenTrash}>Open trash</button></p>}

      <section className="panel stack">
        <h2>Connected assistants</h2>
        {links.map((l) => (
          <div key={l.id} className="stack stack--tight">
          <div className="health__row">
            <span>
              <strong>{l.name}</strong>
              {notesShared && !l.wrapped_key && <span className="small danger"> · can't edit notes, create a new link</span>}
              <span className="small muted"> · {l.last_used_at ? `last used ${when(l.last_used_at)}` : 'not used yet'}</span>
            </span>
            {confirmId === l.id ? (
              <span className="confirm">
                <button className="link danger" onClick={() => disconnect(l.id)}>Disconnect</button>
                <button className="link" onClick={() => setConfirmId(null)}>Cancel</button>
              </span>
            ) : <button className="link" onClick={() => setConfirmId(l.id)}>Disconnect…</button>}
          </div>
          <div className="row-inline" role="group" aria-label={`What ${l.name} can do`}>
            {PERMISSIONS.map(([key, label]) => (
              <label key={key} className="check small">
                <input type="checkbox" checked={l[key]} onChange={() => list.change(() => cloud.setLinkPermission(l.id, key, !l[key]))} /> <span>{label}</span>
              </label>
            ))}
          </div>
          </div>
        ))}
        <p className="small muted">
          Every connected assistant can read this page. The boxes set what else it can do, here and with notes in your vault. Anything it deletes or rewrites can be restored from the trash, and all assistants together can delete at most 10 things a day.{' '}
          {notesShared ? 'It can also read and edit the secure notes in your vault, except hidden ones.' : "It can add notes to your vault, but can't read or edit them."}{' '}
          <button className="link" onClick={onOpenSettings}>Change in Settings</button>
        </p>
        <div className="segments">
          {PROVIDERS.map((p) => (
            <button key={p} type="button" className={provider === p ? 'active' : ''} aria-pressed={provider === p} onClick={() => setProvider(p)}>{p}</button>
          ))}
        </div>
        <button className="btn" onClick={connect} disabled={connecting}>{connecting ? 'Creating link…' : 'Create connection link'}</button>
        {linkError && <p className="error" role="alert">{linkError}</p>}
        {created && (
          <div className="stack" role="status">
            <div className="generated">
              <output className="mono small" aria-label="Connection link">{created.url}</output>
              <button className="icon-btn" aria-label="Copy link" onClick={() => navigator.clipboard.writeText(created.url).then(() => toast.show('Link copied'), () => toast.show('Could not copy. Select the link instead.'))}><Copy /></button>
            </div>
            <p className="notice">Copy it now: it is shown only once. Treat it like a password, because anyone with this link can use this list.</p>
            <p className="small">{STEPS[created.provider]}</p>
          </div>
        )}
      </section>
    </div>
  );
}
