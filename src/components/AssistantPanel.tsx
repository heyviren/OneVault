import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { isOverdue, newLinkToken, type AssistantItem, type AssistantLink, type ItemDraft } from '../lib/assistant';
import type { DropKey } from '../lib/dropbox';
import { wrapNotesKey } from '../lib/noteKey';
import type { Cloud } from '../lib/cloud';
import { toggleNoteLine } from '../lib/entries';
import { Copy, Plus, Trash } from './Icons';
import { NoteBody } from './NoteBody';
import { useToast } from './Toast';

type Provider = 'Claude' | 'ChatGPT' | 'Other';
const PROVIDERS: Provider[] = ['Claude', 'ChatGPT', 'Other'];
const STEPS: Record<Provider, string> = {
  Claude: 'In Claude, open Settings > Connectors and add a custom connector. Paste this link and choose no sign-in. Duet uses the connectors on your Claude account.',
  ChatGPT: 'In ChatGPT on the web, open Settings > Apps (or Plugins) and add a custom MCP server. Paste this link and choose no authentication. Some plans need Developer mode, and some do not allow it.',
  Other: 'Add this link as a remote MCP server, with no sign-in.',
};
const BLANK: ItemDraft = { kind: 'reminder', title: '', body: '', due_at: null };

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
/** ISO time to the local value a datetime-local field expects. */
const toField = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function ItemForm({ initial, onSave, onCancel }: { initial: ItemDraft; onSave: (d: ItemDraft) => Promise<void>; onCancel?: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const isNew = !onCancel;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    setBusy(true);
    try {
      await onSave({ ...draft, title: draft.title.trim(), due_at: draft.kind === 'reminder' ? draft.due_at : null });
      if (isNew) setDraft({ ...BLANK, kind: draft.kind });
    } catch {
      // The panel shows the reason; what was typed stays here.
    }
    setBusy(false);
  };

  return (
    <form className="stack" onSubmit={submit}>
      {isNew && (
        <div className="segments">
          {(['reminder', 'note'] as const).map((k) => (
            <button key={k} type="button" className={draft.kind === k ? 'active' : ''} aria-pressed={draft.kind === k} onClick={() => setDraft({ ...draft, kind: k })}>
              {k === 'note' ? 'Shared note' : 'Reminder'}
            </button>
          ))}
        </div>
      )}
      <label className="field"><span>Title</span><input value={draft.title} maxLength={200} required onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      {draft.kind === 'reminder' && (
        <label className="field">
          <span>Due</span>
          <input type="datetime-local" value={toField(draft.due_at)} onChange={(e) => setDraft({ ...draft, due_at: e.target.value ? new Date(e.target.value).toISOString() : null })} />
        </label>
      )}
      <label className="field"><span>Details</span><textarea value={draft.body} maxLength={20_000} onChange={(e) => setDraft({ ...draft, body: e.target.value })} /></label>
      <div className="row-inline">
        <button className="btn btn--primary" disabled={busy}>{isNew ? <><Plus /> Add</> : 'Save'}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

interface Props {
  cloud: Cloud;
  items: AssistantItem[] | null;
  loadError: string;
  reload: () => Promise<void>;
  /** Make sure private notes can be delivered to this vault. */
  onEnableDrops: () => Promise<DropKey>;
  notesShared: boolean;
  onOpenSettings: () => void;
  onMoveToVault: (item: AssistantItem) => Promise<void>;
}

export function AssistantPanel({ cloud, items, loadError, reload, onEnableDrops, onMoveToVault, notesShared, onOpenSettings }: Props) {
  const toast = useToast();
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  /** Run a change, then show the server's version of the list. */
  const change = async (work: () => Promise<void>) => {
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
      throw err;
    } finally {
      await reload();
    }
  };
  const quietly = (work: () => Promise<void>) => void change(work).catch(() => {});

  // --- connected assistants
  const [links, setLinks] = useState<AssistantLink[]>([]);
  const [provider, setProvider] = useState<Provider>('Claude');
  const [created, setCreated] = useState<{ url: string; provider: Provider } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [linkError, setLinkError] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const loadLinks = useCallback(() => cloud.listAssistantLinks().then(setLinks, () => {}), [cloud]);
  useEffect(() => { loadLinks(); }, [loadLinks]);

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
    loadLinks();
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
    loadLinks();
  };

  const active = (items ?? []).filter((i) => !i.deleted_at);
  const removed = (items ?? []).filter((i) => i.deleted_at);

  return (
    <div className="page__inner">
      <h1>Assistant</h1>
      <p className="notice">
        Notes you ask Claude or ChatGPT to save go straight into your encrypted vault. This page holds reminders and shared notes, which assistants can read and change. They are not end-to-end encrypted, so don't put passwords or card numbers here.
      </p>

      {(error || loadError) && <p className="error" role="alert">{error || loadError}</p>}

      {active.length > 0 && (
        <section className="panel" aria-label="Reminders and shared notes">
          {active.map((item) => (
            <div key={item.id} className="kv assistant-item">
              {editing === item.id ? (
                <ItemForm
                  initial={item}
                  onCancel={() => setEditing(null)}
                  onSave={async ({ title, body, due_at }) => {
                    await change(() => cloud.updateAssistantItem(item.id, { title, body, due_at }));
                    setEditing(null);
                  }}
                />
              ) : (
                <>
                  <div className="kv__row">
                    {item.kind === 'reminder' ? (
                      <label className={`check note__check assistant-item__title ${item.done ? 'done' : ''}`}>
                        <input type="checkbox" checked={item.done} onChange={() => quietly(() => cloud.updateAssistantItem(item.id, { done: !item.done }))} />
                        <span>{item.title}</span>
                      </label>
                    ) : <span className="assistant-item__title">{item.title}</span>}
                    <button className="link" onClick={() => setEditing(item.id)}>Edit</button>
                    <button className="icon-btn" aria-label={`Delete ${item.title}`} onClick={() => quietly(() => cloud.updateAssistantItem(item.id, { deleted_at: new Date().toISOString() }))}><Trash /></button>
                  </div>
                  {item.body && <NoteBody notes={item.body} onToggle={(line) => quietly(() => cloud.updateAssistantItem(item.id, { body: toggleNoteLine(item.body, line) }))} />}
                  <div className="small muted">
                    {item.due_at && <span className={isOverdue(item) ? 'danger' : ''}>{isOverdue(item) ? 'Overdue: ' : 'Due '}{when(item.due_at)}</span>}
                    {item.due_at && item.changed_by && ' · '}
                    {item.changed_by && `Changed by ${item.changed_by}`}
                  </div>
                  {item.kind === 'note' && <button className="link small" onClick={() => quietly(async () => { await onMoveToVault(item); toast.show('Moved to your vault'); })}>Move to Vault</button>}
                </>
              )}
            </div>
          ))}
        </section>
      )}
      {items && active.length === 0 && <p className="muted">No reminders or shared notes yet.</p>}

      <section className="panel stack">
        <h2>Add</h2>
        <ItemForm initial={BLANK} onSave={(d) => change(() => cloud.addAssistantItem(d))} />
      </section>

      {removed.length > 0 && (
        <details className="panel">
          <summary>Recently deleted ({removed.length})</summary>
          {removed.map((item) => (
            <div key={item.id} className="kv kv__row">
              <span className="kv__value">{item.title}{item.changed_by && <span className="small muted"> · deleted by {item.changed_by}</span>}</span>
              <button className="link" onClick={() => quietly(() => cloud.updateAssistantItem(item.id, { deleted_at: null }))}>Restore</button>
            </div>
          ))}
        </details>
      )}

      <section className="panel stack">
        <h2>Connected assistants</h2>
        {links.map((l) => (
          <div key={l.id} className="health__row">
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
        ))}
        <p className="small muted">
          A connected assistant can read, add, change and delete the reminders and shared notes on this page.{' '}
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
