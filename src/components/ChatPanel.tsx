import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from 'react';
import type { Chat, ChatHost, Turn } from '../lib/ai';
import type { Change } from '../lib/aiTools';
import { REPEATS } from '../lib/dates';
import { EXPENSE_KINDS } from '../lib/expenseData';
import { money } from '../lib/expenses';
import type { AiAccess, AiSettings } from '../lib/types';
import { AnswerText } from './AnswerText';
import { Back, Lock } from './Icons';
import { showDay } from './PersonCard';
import { Scene } from './Scene';

const MODELS = [
  { id: 'claude-opus-5-6', name: 'Opus 5.6', about: 'Best answers' },
  { id: 'claude-sonnet-5-6', name: 'Sonnet 5.6', about: 'About half the price' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', about: 'Fastest and cheapest' },
];
const ACCESS: [keyof AiAccess, string, string][] = [
  ['spending', 'Expenses and subscriptions', 'Shops, amounts, dates and budgets'],
  ['notes', 'Notes', 'Except hidden ones. It can also suggest edits'],
  ['people', 'People', 'Names, companies, birthdays and last contact'],
  ['names', 'Names of other items', 'Such as "Netflix" or "HDFC card", and nothing inside them'],
];
const IDEAS: [keyof AiAccess | null, string][] = [
  [null, 'What do I have to do this week?'], [null, 'Remind me to pay rent on the 1st of every month'],
  ['spending', 'Where did my money go this month?'], ['notes', 'Find my notes about travel'], ['people', 'Whose birthday is next?'],
];

export interface ChatStore {
  chat: Chat | null;
  /** The settings the chat was started with. New ones need a new chat. */
  stamp: number;
}

interface Props {
  settings: AiSettings | undefined;
  store: RefObject<ChatStore>;
  host: ChatHost;
  onSave: (s: AiSettings) => void;
}

const NO_TURNS: readonly Turn[] = [];
const nothing = () => () => {};
const load = () => import('../lib/ai').catch(() => { throw new Error('The chat could not be loaded. Check your internet connection, then close OneVault and open it again.'); });

export function ChatPanel({ settings, store, host, onSave }: Props) {
  const [editing, setEditing] = useState(false);
  if (store.current.chat && store.current.stamp !== settings?.changedAt) {
    store.current.chat.stop();
    store.current = { chat: null, stamp: 0 };
  }
  if (!settings?.key || editing) return <ChatSetup settings={settings} onSave={(s) => { onSave(s); setEditing(false); }} onCancel={settings?.key ? () => setEditing(false) : undefined} />;
  return <Conversation key={settings.changedAt} settings={settings} store={store} host={host} onEdit={() => setEditing(true)} />;
}

function Conversation({ settings, store, host, onEdit }: { settings: AiSettings; store: RefObject<ChatStore>; host: ChatHost; onEdit: () => void }) {
  const [chat, setChat] = useState(store.current.chat);
  const turns = useSyncExternalStore(chat?.subscribe ?? nothing, chat?.getTurns ?? (() => NO_TURNS));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const busy = starting || !!chat?.busy;
  const asking = turns.some((t) => t.who === 'change' && t.state === 'asking');
  useEffect(() => { if (turns.length) end.current?.scrollIntoView({ block: 'end' }); }, [turns]);

  const send = async (words: string) => {
    if (!words.trim() || busy) return;
    setError('');
    setStarting(true);
    try {
      let c = chat;
      if (!c) {
        const { Chat } = await load();
        c = new Chat(settings, host);
        store.current = { chat: c, stamp: settings.changedAt };
        setChat(c);
      }
      setText('');
      void c.send(words.trim());
    } catch (err) {
      setError((err as Error).message);
    }
    setStarting(false);
  };
  const fresh = () => {
    chat?.stop();
    store.current = { chat: null, stamp: 0 };
    setChat(null);
  };

  const reads = ['reminders', ...ACCESS.filter(([k]) => settings.can[k]).map(([, label]) => label.toLowerCase())].join(', ');
  return (
    <>
      <div className="health__row">
        <p className="small muted">Claude {MODELS.find((m) => m.id === settings.model)?.name} can read: {reads}. <button className="link" onClick={onEdit}>Change</button></p>
        {turns.length > 0 && <button className="btn btn--small" onClick={fresh}>New chat</button>}
      </div>
      {turns.length === 0 && (
        <div className="chat__ideas">
          <Scene name="orb" />
          <h2>What can I help with?</h2>
          {IDEAS.filter(([k]) => !k || settings.can[k]).map(([, idea]) => <button key={idea} className="btn" onClick={() => send(idea)}>{idea}</button>)}
        </div>
      )}
      <div className="chat" role="log" aria-label="Chat">
        {turns.map((t) => t.who === 'change'
          ? <ChangeCard key={t.id} turn={t} onAnswer={(yes) => chat?.answer(t.id, yes)} />
          : <div key={t.id} className={`bubble bubble--${t.who}`} role={t.who === 'problem' ? 'alert' : undefined}>{t.who === 'claude' ? <AnswerText text={t.text} /> : t.text}</div>)}
        {busy && !asking && <p className="chat__busy muted small" role="status"><span /><span /><span /> Claude is working</p>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="chat__bar" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(text); }}>
        <textarea aria-label="Message to Claude" placeholder="Ask about your vault" rows={1} maxLength={20_000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text); } }} />
        {busy ? <button type="button" className="btn" onClick={() => chat?.stop()}>Stop</button>
          : <button className="icon-btn chat__send" aria-label="Send" disabled={!text.trim()}><Back /></button>}
      </form>
      <div ref={end} />
    </>
  );
}

const showTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function describe(c: Change): { title: string; button: string; done: string; lines: [string, string][]; text?: string } {
  switch (c.kind) {
    case 'note': return { title: 'Add a note', button: 'Add', done: 'Added to your vault', lines: [['Title', c.title]], text: c.text };
    case 'edit': return { title: 'Change a note', button: 'Save', done: 'Saved. The old text is under Versions', lines: [['Title', c.title]], text: c.text };
    case 'expense': {
      const x = c.expense;
      return { title: 'Add an expense', button: 'Add', done: 'Added to Expenses', lines: [['Name', x.merchant], [EXPENSE_KINDS[x.kind], money(Math.round(x.amount * 100), x.currency)], ['Date', showDay(x.day)], ...(x.category ? [['Category', x.category] as [string, string]] : []), ...(x.note ? [['Note', x.note] as [string, string]] : [])] };
    }
    case 'reminder': {
      const d = c.draft;
      return { title: 'Add a reminder', button: 'Add', done: 'Reminder added', lines: [['Title', d.title], ...(d.due_at ? [['When', showTime(d.due_at)] as [string, string]] : []), ...(d.repeat ? [['Repeats', REPEATS[d.repeat]] as [string, string]] : []), ...(d.notify_minutes ? [['Notification', `${d.notify_minutes} minutes before`] as [string, string]] : [])], text: d.body || undefined };
    }
    case 'update': {
      const x = c.change;
      const trash = !!x.deleted_at;
      return { title: trash ? 'Move to the trash' : 'Change a reminder', button: trash ? 'Move to trash' : 'Save', done: trash ? 'Moved to the trash' : 'Saved', lines: [['Reminder', c.name], ...(x.title ? [['New title', x.title] as [string, string]] : []), ...(x.due_at ? [['When', showTime(x.due_at)] as [string, string]] : []), ...(x.done === undefined ? [] : [['Done', x.done ? 'Yes' : 'No'] as [string, string]])], text: x.body };
    }
  }
}

function ChangeCard({ turn, onAnswer }: { turn: Extract<Turn, { who: 'change' }>; onAnswer: (yes: boolean) => void }) {
  const d = describe(turn.change);
  return (
    <section className="panel stack stack--tight chat__change" aria-label={d.title}>
      <strong>{d.title}</strong>
      <dl>{d.lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {d.text !== undefined && <pre className="chat__text" tabIndex={0}>{d.text || '(empty)'}</pre>}
      {turn.state === 'asking' ? <div className="row-inline"><button className="btn btn--primary" onClick={() => onAnswer(true)}>{d.button}</button><button className="btn" onClick={() => onAnswer(false)}>No</button></div>
        : <p className={`small ${turn.state === 'failed' ? 'error' : 'muted'}`} role="status">{{ saving: 'Saving…', done: d.done, refused: 'Not changed', failed: turn.note }[turn.state]}</p>}
    </section>
  );
}

function ChatSetup({ settings, onSave, onCancel }: { settings: AiSettings | undefined; onSave: (s: AiSettings) => void; onCancel?: () => void }) {
  const has = !!settings?.key;
  const [key, setKey] = useState('');
  const [model, setModel] = useState(settings?.model || MODELS[0].id);
  const [can, setCan] = useState<AiAccess>(settings?.can ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const use = key.trim() || settings?.key || '';
    setError('');
    if (!/^sk-ant-[\x21-\x7e]+$/.test(use)) return setError('A Claude API key starts with sk-ant-.');
    if (use.startsWith('sk-ant-admin')) return setError('That is an admin key. Make a normal API key instead.');
    setBusy(true);
    try {
      await (await load()).checkKey(use, model);
      onSave({ key: use, model, can, changedAt: Date.now() });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <form className="panel stack" onSubmit={submit}>
      <h2>{has ? 'Chat settings' : 'Chat with Claude in OneVault'}</h2>
      {!has && (
        <>
          <p>Ask about your reminders, spending and notes, or have things added for you. Claude asks before it changes anything.</p>
          <ol className="small stack--tight">
            <li>Sign in to the <a href="https://platform.claude.com" target="_blank" rel="noopener noreferrer">Claude Console</a>. It is billed separately from the Claude app.</li>
            <li>Add a little credit under Billing, and set a monthly spend limit.</li>
            <li>Make a key under API keys, and paste it here.</li>
          </ol>
        </>
      )}
      <label className="field"><span>{has ? 'New API key (leave empty to keep yours)' : 'Claude API key'}</span><input type="password" className="mono" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} required={!has} onChange={(e) => setKey(e.target.value)} /></label>
      <label className="field"><span>Model</span><select value={model} onChange={(e) => setModel(e.target.value)}>{MODELS.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.about}</option>)}</select></label>
      <fieldset className="stack stack--tight chat__access">
        <legend>What Claude can read</legend>
        <label className="check"><input type="checkbox" checked disabled /> <span>Reminders and shared notes</span></label>
        {ACCESS.map(([k, label, about]) => <label key={k} className="check"><input type="checkbox" checked={!!can[k]} onChange={() => setCan({ ...can, [k]: !can[k] })} /> <span>{label}<br /><span className="small muted">{about}</span></span></label>)}
      </fieldset>
      <p className="notice">What Claude reads to answer you, and what you type, goes to Anthropic, which may keep it for a time. If a note holds a password, set it to stay hidden first.</p>
      <p className="small muted"><Lock width={14} height={14} /> Passwords, card and account numbers and codes are never sent. Your key is stored inside your encrypted vault and goes straight to Anthropic, never to our server.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-inline">
        <button className="btn btn--primary" disabled={busy}>{busy ? 'Checking your key…' : has ? 'Save' : 'Start'}</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>Cancel</button>}
        {has && <button type="button" className="btn btn--ghost danger" onClick={() => onSave({ key: '', model, can: {}, changedAt: Date.now() })}>Remove key and turn off</button>}
      </div>
    </form>
  );
}
