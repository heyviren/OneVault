import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteForever, duplicateEntry, parseTags, prepareForSave, searchText, toggleNoteLine } from '../lib/entries';
import { editNote, openChecks, parseMarkdownFile, preview } from '../lib/notes';
import type { AiSettings, Entry, EntryType, NoteEntry, VaultData, MoneySettings, Widget } from '../lib/types';
import { emptyEntry } from '../lib/types';
import type { Session } from '../lib/vault';
import type { DropKey } from '../lib/dropbox';
import type { Cloud, EmergencyContact } from '../lib/cloud';
import { opensAt } from '../lib/emergency';
import { RECORD_KINDS, recordKind } from '../lib/records';
import { isExpense, makeExpense, vaultFull, withoutRepeats } from '../lib/expenses';
import { birthdaysOn, catchUpDay, isPerson, type PersonEntry } from '../lib/people';
import { dayKey } from '../lib/calendar';
import { nextRenewal } from '../lib/dates';
import { TodayPanel } from './TodayPanel';
import { missingTwoFactor } from '../lib/twofa';
import type { SyncStatus } from '../App';
import { analyzeHealth, hostOf } from '../lib/health';
import { isOverdue, type AssistantItem } from '../lib/assistant';
import { useAssistantItems } from '../lib/useAssistantItems';
import { AssistantPanel } from './AssistantPanel';
import { BulkBar } from './BulkBar';
import { CalendarPanel } from './CalendarPanel';
import { CodesPanel } from './CodesPanel';
import { TrashList } from './TrashList';
import { Avatar } from './Avatar';
import { EntryDetail } from './EntryDetail';
import { EntryEditor } from './EntryEditor';
import { GeneratorPanel } from './GeneratorPanel';
import { HealthPanel, type HealthFilter } from './HealthPanel';
import { NoteList } from './NoteList';
import { NotePage } from './NotePage';
import { PeoplePanel } from './PeoplePanel';
import { SettingsPanel } from './SettingsPanel';
import { ExpensesPanel } from './ExpensesPanel';
import { ChatPanel, type ChatStore } from './ChatPanel';
import type { Change } from '../lib/aiTools';
import { CreateMenu, type Creation } from './CreateMenu';
import { SearchDialog } from './SearchDialog';
import { SetupGuide } from './SetupGuide';
import { addImage, MAX_IMAGES } from '../lib/images';
import { useToast } from './Toast';
import { TYPE_META, typeIcon, typeLabel } from './typeMeta';
import { Archive, Calendar, Checklist, Clock, Dice, File as FileIcon, Folder, Gear, Grid, House, Key, Lock, Logo, Plus, Refresh, Search, Shield, Spark, Star, Tag, Trash, Users, Wallet, Warn } from './Icons';

type Filter = 'all' | 'favorites' | 'archive' | 'trash' | EntryType | HealthFilter | 'todo' | 'files' | 'subscriptions' | `tag:${string}` | `folder:${string}`;
type Page = 'vault' | 'people' | 'expenses' | 'today' | 'calendar' | 'health' | 'assistant' | 'codes' | 'generator' | 'settings';
type Sort = 'name' | 'updated' | 'created';

const SORTS: Record<Sort, string> = { name: 'Name', updated: 'Recently changed', created: 'Recently added' };
const SORT_KEY = 'onevault-sort';
const NOTE_SORT_KEY = 'onevault-sort-notes';
const savedSort = (key: string, fallback: Sort): Sort => {
  const saved = localStorage.getItem(key);
  return saved && Object.hasOwn(SORTS, saved) ? (saved as Sort) : fallback;
};
const isNoteFilter = (f: Filter) => f === 'note' || f === 'todo' || f === 'files' || f.startsWith('folder:');
const HEALTH_TITLES: Record<HealthFilter, string> = {
  weak: 'Weak passwords', reused: 'Reused passwords', old: 'Old passwords', expiring: 'Expiring soon', breached: 'Breached passwords', no2fa: 'Two-factor codes available', insecure: 'Unsafe websites',
};
const TYPES = Object.keys(TYPE_META) as EntryType[];

const isSubscription = (e: Entry) => e.type === 'record' && e.kind === 'subscription';

/** Price and renewal date, for the list of subscriptions. */
function subscriptionLine(e: Entry): string {
  if (e.type !== 'record') return '';
  const { price, cycle } = e.fields;
  const renews = e.fields.renews && nextRenewal(e.fields.renews, cycle, dayKey(new Date()));
  const date = renews ? new Date(`${renews}T23:59:59`) : null;
  const when = date && `${date.getTime() < Date.now() ? 'renewal date was' : 'renews'} ${date.toLocaleDateString(undefined, { dateStyle: 'medium' })}`;
  return [price, when].filter(Boolean).join(' · ') || 'No price or renewal date';
}

function subtitle(e: Entry): string {
  switch (e.type) {
    case 'login': return e.username || hostOf(e.url);
    case 'card': return e.number ? `•••• ${e.number.replace(/\s/g, '').slice(-4)}` : e.cardholder;
    case 'note': return preview(e);
    case 'identity': return e.fullName || e.documentType;
    case 'bank': return e.bankName || e.accountHolder;
    case 'record': return [typeLabel(e), e.fields[recordKind(e).subtitle]].filter(Boolean).join(' · ');
    default: return '';
  }
}

interface Props {
  cloud: Cloud;
  data: VaultData;
  session: Session;
  email: string;
  status: SyncStatus;
  onChange: (d: VaultData, typing?: boolean) => void;
  onLock: () => void;
  onSignOut: () => void;
  onAddUser: () => void;
  onEnableDrops: () => Promise<DropKey>;
  onShareNotes: (on: boolean) => Promise<void>;
  onMoveToVault: (item: AssistantItem) => Promise<void>;
  onChangePassword: (s: Session, newPassword: string, currentPassword: string) => Promise<void>;
  onDeleteAccount: (password: string) => Promise<void>;
}

const STATUS_LABEL: Record<SyncStatus, string> = { synced: 'Synced', saving: 'Saving…', offline: 'Offline · will retry' };

export function VaultView({ cloud, data, session, email, status, onChange, onLock, onSignOut, onAddUser, onEnableDrops, onMoveToVault, onShareNotes, onChangePassword, onDeleteAccount }: Props) {
  const [page, setPage] = useState<Page>('today');
  const [startDay, setStartDay] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ entry: Entry; isNew: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [itemSort, setItemSort] = useState(() => savedSort(SORT_KEY, 'name'));
  const [noteSort, setNoteSort] = useState(() => savedSort(NOTE_SORT_KEY, 'updated'));
  const inNotes = isNoteFilter(filter);
  const sort = inNotes ? noteSort : itemSort;
  const [folderName, setFolderName] = useState<string | null>(null);
  const [personId, setPersonId] = useState<string | null>(null);
  const [newPerson, setNewPerson] = useState(0);
  /** What the page being opened should start with. */
  const [opening, setOpening] = useState<{ id?: string; section?: string } | null>(null);
  const [searching, setSearching] = useState<string | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [breached, setBreached] = useState<Set<string> | null>(null);
  const assistant = useAssistantItems(cloud);
  const overdue = (assistant.items ?? []).filter((i) => isOverdue(i)).length;
  const { reload } = assistant;
  useEffect(() => {
    if (location.hash === '#calendar') history.replaceState(null, '', location.pathname);
    const onMessage = (e: MessageEvent) => {
      if (e.data !== 'open-calendar') return;
      setPage('today');
      setDraft(null);
      reload();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [reload]);
  const searchRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  // Ctrl/Cmd+K searches everything. "/" does too, except in the Vault, which has its own search box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, select');
      const everything = e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey);
      if (!everything && !(e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) return;
      if (document.querySelector('dialog[open]')) return;
      e.preventDefault();
      if (!everything && searchRef.current) searchRef.current.focus();
      else setSearching((now) => now ?? '');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const health = useMemo(() => analyzeHealth(data.entries), [data.entries]);

  const no2fa = useMemo(() => missingTwoFactor(data.entries), [data.entries]);

  const counts = useMemo(() => {
    const c = { all: 0, favorites: 0, archive: 0, trash: 0, login: 0, card: 0, note: 0, identity: 0, bank: 0, record: 0 };
    for (const e of data.entries) {
      if (e.deletedAt) {
        c.trash++;
        continue;
      }
      if (e.archivedAt) {
        c.archive++;
        continue;
      }
      if (isPerson(e) || isExpense(e)) continue;
      c.all++;
      c[e.type]++;
      if (e.favorite) c.favorites++;
    }
    return c;
  }, [data.entries]);

  const subscriptions = data.entries.filter((e) => isSubscription(e) && !e.deletedAt && !e.archivedAt).length;
  const tags = useMemo(
    () => [...new Set(data.entries.filter((e) => !e.deletedAt && !e.archivedAt && !isPerson(e) && !isExpense(e)).flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b)),
    [data.entries],
  );
  const liveNotes = useMemo(() => data.entries.filter((e): e is NoteEntry => e.type === 'note' && !e.deletedAt), [data.entries]);
  const folders = useMemo(() => [...new Set(liveNotes.filter((n) => !n.archivedAt).map((n) => n.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [liveNotes]);
  const people = useMemo(() => data.entries.filter((e): e is PersonEntry => isPerson(e) && !e.deletedAt && !e.archivedAt), [data.entries]);
  const todayKey = dayKey(new Date());
  const peopleDue = useMemo(() => new Set([...people.filter((p) => (catchUpDay(p) ?? '9') <= todayKey), ...birthdaysOn(people, todayKey)]).size, [people, todayKey]);
  const issues = new Set([...health.weak, ...health.reused, ...health.old, ...health.expiring, ...health.insecure, ...(breached ?? [])]).size;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.entries
      .filter((e) => {
        if (!!e.deletedAt !== (filter === 'trash')) return false;
        if (filter !== 'trash' && !!e.archivedAt !== (filter === 'archive')) return false;
        if (isExpense(e) && filter !== 'trash' && filter !== 'archive') return false;
        // People have their own page, and only show up here when searched for.
        if (isPerson(e) && !(filter === 'trash' || filter === 'archive' || (filter === 'all' && q))) return false;
        if (filter.startsWith('tag:')) return e.tags.includes(filter.slice(4));
        if (filter.startsWith('folder:')) return e.type === 'note' && e.folder === filter.slice(7);
        switch (filter) {
          case 'trash': return true;
          case 'archive': return true;
          case 'all': return true;
          case 'favorites': return e.favorite;
          case 'todo': return e.type === 'note' && !e.concealed && openChecks(e) > 0;
          case 'subscriptions': return isSubscription(e);
          case 'files': return e.type === 'note' && e.images.length > 0;
          case 'weak': return health.weak.has(e.id);
          case 'reused': return health.reused.has(e.id);
          case 'old': return health.old.has(e.id);
          case 'expiring': return health.expiring.has(e.id);
          case 'no2fa': return no2fa.has(e.id);
          case 'insecure': return health.insecure.has(e.id);
          case 'breached': return !!breached?.has(e.id);
          default: return e.type === filter;
        }
      })
      .filter((e) => !q || searchText(e).includes(q))
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || (sort === 'updated' ? b.updatedAt - a.updatedAt : sort === 'created' ? b.createdAt - a.createdAt : 0) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }, [data.entries, filter, query, health, no2fa, breached, sort]);

  // Reminders and shared notes live outside the vault, but are listed with it so nothing seems lost.
  const q = query.trim().toLowerCase();
  const shared = (assistant.items ?? []).filter(
    (i) => !i.deleted_at && !i.done && (filter === 'all' || (filter === 'note' && i.kind === 'note')) && (!q || `${i.title} ${i.body}`.toLowerCase().includes(q)),
  );

  const trashedShared = (assistant.items ?? []).filter((i) => i.deleted_at && (!q || `${i.title} ${i.body}`.toLowerCase().includes(q)));
  const inTrash = counts.trash + (assistant.items ?? []).filter((i) => i.deleted_at).length;

  const selected = data.entries.find((e) => e.id === selectedId) ?? null;

  const save = (entry: Entry) => {
    const previous = data.entries.find((e) => e.id === entry.id);
    const stamped = prepareForSave(entry, previous);
    // A changed password has not been checked yet.
    if (previous?.type === 'login' && entry.type === 'login' && previous.password !== entry.password && breached?.has(entry.id)) {
      setBreached(new Set([...breached].filter((id) => id !== entry.id)));
    }
    onChange({ ...data, entries: previous ? data.entries.map((e) => (e.id === entry.id ? stamped : e)) : [...data.entries, stamped] });
    setDraft(null);
    setSelectedId(entry.id);
  };

  /** Change one entry and stamp it, so the change wins when devices merge. */
  const patch = (id: string, change: Partial<Entry>) =>
    onChange({ ...dataRef.current, entries: dataRef.current.entries.map((e) => (e.id === id ? ({ ...e, ...change, updatedAt: Date.now() } as Entry) : e)) });

  // Notes save themselves while typing, from timers and uploads, so always start from the newest vault.
  const dataRef = useRef(data);
  dataRef.current = data;
  const writeNote = (start: NoteEntry, change: (n: NoteEntry) => NoteEntry, { typing = false, leaving = false } = {}) => {
    const now = dataRef.current;
    const found = now.entries.find((e) => e.id === start.id);
    const current = found?.type === 'note' ? found : start;
    if (current.deletedAt || (!found && Object.hasOwn(now.deleted, start.id))) return;
    const next = change(current);
    if (next === current) return;
    dataRef.current = { ...now, entries: found ? now.entries.map((e) => (e === found ? next : e)) : [...now.entries, next] };
    onChange(dataRef.current, typing);
    if (!found && !leaving) {
      setDraft((d) => (d?.entry.id === start.id ? null : d));
      setSelectedId(start.id);
    }
  };

  const stopSharing = (entry: Entry) => {
    const ids = entry.shares?.filter((s) => s.createdAt > Date.now() - 31 * 86_400_000).map((s) => s.id) ?? [];
    if (ids.length) cloud.removeShares(ids).catch(() => toast.show('The share link for this item could not be stopped. Restore the item and stop it there.'));
  };

  const remove = (entry: Entry) => {
    stopSharing(entry);
    if (entry.deletedAt) onChange(deleteForever(data, [entry.id]));
    else {
      patch(entry.id, { deletedAt: Date.now() });
      toast.show('Moved to trash', { label: 'Undo', run: () => restoreRef.current(entry.id) });
    }
    setSelectedId(null);
    setDraft(null);
  };

  // The undo button can be pressed after other changes, so it must not use the vault as it was.
  const restoreRef = useRef((_id: string) => {});
  restoreRef.current = (id) => patch(id, { deletedAt: undefined });

  const restore = (entry: Entry) => {
    patch(entry.id, { deletedAt: undefined });
    setSelectedId(null);
    toast.show('Restored');
  };

  const duplicate = (entry: Entry) => {
    const copy = duplicateEntry(entry);
    onChange({ ...data, entries: [...data.entries, copy] });
    setSelectedId(copy.id);
    toast.show('Duplicated');
  };

  const archive = (entry: Entry) => {
    const undo = entry.archivedAt;
    patch(entry.id, { archivedAt: undo ? undefined : Date.now() });
    setSelectedId(null);
    toast.show(undo ? 'Back in your vault' : 'Archived', { label: 'Undo', run: () => patch(entry.id, { archivedAt: undo }) });
  };

  const saveWidgets = (widgets: Widget[]) => {
    dataRef.current = { ...dataRef.current, settings: { ...dataRef.current.settings, widgets, widgetsAt: Date.now() } };
    onChange(dataRef.current);
  };
  const saveMoney = (change: (m: MoneySettings) => MoneySettings) => {
    const { settings } = dataRef.current;
    dataRef.current = { ...dataRef.current, settings: { ...settings, money: change(settings.money ?? {}), moneyAt: Date.now() } };
    onChange(dataRef.current);
  };
  const tickLine = (note: NoteEntry, line: number) => {
    const flip = (from: string) => writeNote(note, (n) => (n.notes === from ? { ...n, notes: toggleNoteLine(from, line), updatedAt: Math.max(Date.now(), n.updatedAt + 1) } : n), { leaving: true });
    flip(note.notes);
    toast.show('Ticked off', { label: 'Undo', run: () => flip(toggleNoteLine(note.notes, line)) });
  };

  // --- acting on several items
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const chosen = visible.filter((e) => picked?.has(e.id));
  const changeMany = (ids: string[], change: (e: Entry) => Partial<Entry>) => {
    const set = new Set(ids);
    const now = Date.now();
    onChange({ ...dataRef.current, entries: dataRef.current.entries.map((e) => (set.has(e.id) ? ({ ...e, ...change(e), updatedAt: Math.max(now, e.updatedAt + 1) } as Entry) : e)) });
  };
  /** Runs a change on the ticked items, with an undo that touches only those items. */
  const bulk = (done: string, change: (e: Entry) => Partial<Entry>, undo: (before: Entry) => Partial<Entry>) => {
    const before = new Map(chosen.map((e) => [e.id, e]));
    changeMany([...before.keys()], change);
    setPicked(null);
    toast.show(`${before.size} ${before.size === 1 ? 'item' : 'items'} ${done}`, { label: 'Undo', run: () => undoRef.current([...before.keys()], (e) => undo(before.get(e.id)!)) });
  };
  const undoRef = useRef(changeMany);
  undoRef.current = changeMany;

  // --- someone asking for emergency access
  const [asking, setAsking] = useState<EmergencyContact[]>([]);
  useEffect(() => {
    const check = () => { cloud.listEmergencyContacts().then((all) => setAsking(all.filter((c) => c.requested_at)), () => {}); };
    check();
    const timer = window.setInterval(check, 5 * 60_000);
    return () => clearInterval(timer);
  }, [cloud, page]);

  const openPerson = (id: string | null) => {
    go('people');
    setPersonId(id);
  };
  const openEntry = (id: string) => {
    go('vault', 'all');
    setSelectedId(id);
  };
  const startNew = (type: EntryType, kind?: string) => {
    setMenuOpen(false);
    if (kind === 'person') {
      openPerson(null);
      return setNewPerson((n) => n + 1);
    }
    setPage('vault');
    const entry = emptyEntry(type);
    if (entry.type === 'record' && kind) entry.kind = kind;
    if (entry.type === 'note' && filter.startsWith('folder:')) entry.folder = filter.slice(7);
    setDraft({ entry, isNew: true });
  };

  const create = (what: Creation) => {
    if (what === 'reminder' || what === 'expense') {
      go(what === 'reminder' ? 'today' : 'expenses');
      return setOpening({});
    }
    if (what === 'person') return startNew('record', 'person');
    go('vault', what === 'note' ? 'note' : 'all');
    startNew(what);
  };
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  /** Keep photos as a new note. Nothing is saved if the vault locks before they are uploaded. */
  const savePhotos = async (files: File[]) => {
    if (files.length > MAX_IMAGES) return toast.show(`Choose up to ${MAX_IMAGES} photos at a time`);
    toast.show(files.length === 1 ? 'Encrypting your photo…' : 'Encrypting your photos…');
    const images: Entry['images'] = [];
    let problem = '';
    for (const f of files) {
      try {
        images.push(await addImage(cloud, f));
      } catch (err) {
        problem = err instanceof Error ? err.message : 'That photo could not be saved.';
      }
    }
    if (!here.current) return;
    if (!images.length) return toast.show(problem);
    const title = `${images.length === 1 ? 'Photo' : 'Photos'}, ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
    const entry = { ...emptyEntry('note'), rich: true, title, images } as Entry;
    dataRef.current = { ...dataRef.current, entries: [...dataRef.current.entries, entry] };
    onChange(dataRef.current);
    openEntry(entry.id);
    toast.show(images.length < files.length ? `${files.length - images.length} could not be saved. ${problem}` : 'Saved as a note');
  };
  // --- chat with Claude. It lasts until the vault locks.
  const [assistantTab, setAssistantTab] = useState<'chat' | 'list'>(data.settings.ai?.key ? 'chat' : 'list');
  const chatStore = useRef<ChatStore>({ chat: null, stamp: 0 });
  useEffect(() => () => chatStore.current.chat?.stop(), []);
  /** Carry out a change the user approved in the chat, on the vault as it is now. */
  const applyChange = async (c: Change) => {
    const now = dataRef.current;
    if (c.kind === 'reminder' || c.kind === 'update') {
      await (c.kind === 'reminder' ? cloud.addAssistantItem(c.draft) : cloud.updateAssistantItem(c.id, c.change));
      return assistant.reload();
    }
    let entries: Entry[];
    if (c.kind === 'edit') {
      const note = now.entries.find((e) => e.id === c.id);
      if (note?.type !== 'note' || note.deletedAt || note.concealed || note.notes !== c.base) throw new Error('The note has changed since it was read, so nothing was saved.');
      const next = editNote(note, { title: c.title, notes: c.text }, note, true);
      entries = now.entries.map((e) => (e === note ? next : e));
    } else {
      const added = c.kind === 'note' ? [{ ...emptyEntry('note'), title: c.title, notes: c.text } as Entry] : withoutRepeats([makeExpense(c.expense, now.settings.money)], now.entries.filter(isExpense));
      if (vaultFull(now.entries, added)) throw new Error('Your vault is full, so nothing was added.');
      entries = [...now.entries, ...added];
    }
    dataRef.current = { ...now, entries };
    onChange(dataRef.current);
  };
  const chatNow = useRef({ items: assistant.items, apply: applyChange });
  chatNow.current = { items: assistant.items, apply: applyChange };
  const [chatHost] = useState(() => ({ context: () => ({ data: dataRef.current, items: chatNow.current.items }), apply: (c: Change) => chatNow.current.apply(c) }));
  const openAssistant = (tab: 'chat' | 'list') => {
    go('assistant');
    setAssistantTab(tab);
  };
  const saveAi = (ai: AiSettings) => {
    dataRef.current = { ...dataRef.current, settings: { ...dataRef.current.settings, ai } };
    onChange(dataRef.current);
  };

  const openSettings = (section: string) => {
    go('settings');
    setOpening({ section });
  };
  const openFound = (e: Entry) => {
    if (isPerson(e)) return openPerson(e.id);
    if (!isExpense(e)) {
      go('vault', e.archivedAt ? 'archive' : 'all');
      return setSelectedId(e.id);
    }
    go('expenses');
    setOpening({ id: e.id });
  };

  const importNotes = async (files: File[]) => {
    const added: Entry[] = [];
    for (const f of files) if (f.size <= 500_000) added.push(parseMarkdownFile(f.name, await f.text()));
    if (added.length) onChange({ ...dataRef.current, entries: [...dataRef.current.entries, ...added] });
    const skipped = files.length - added.length;
    toast.show(`${added.length} ${added.length === 1 ? 'note' : 'notes'} imported${skipped ? `, ${skipped} too big` : ''}`);
    if (added.length) go('vault', 'note');
  };

  const renameFolder = (from: string, to: string) => {
    const now = Date.now();
    onChange({ ...dataRef.current, entries: dataRef.current.entries.map((e) => (e.type === 'note' && e.folder === from ? { ...e, folder: to, updatedAt: Math.max(now, e.updatedAt + 1) } : e)) });
    setFolderName(null);
    setFilter(to ? `folder:${to}` : 'note');
  };

  const go = (p: Page, f?: Filter) => {
    setPage(p);
    if (f) setFilter(f);
    setDraft(null);
    setSelectedId(null);
    setFolderName(null);
    setPicked(null);
    setPersonId(null);
    setNewPerson(0);
    setStartDay(null);
    setOpening(null);
    tabbar.current?.classList.remove('tabbar--small');
  };

  const navItem = (f: Filter, label: string, Icon: typeof Key, count = 0) => (
    <button key={f} className={`nav__item ${page === 'vault' && filter === f ? 'active' : ''}`} onClick={() => go('vault', f)}>
      <Icon /> <span>{label}</span>
      {count > 0 && <span className="badge">{count}</span>}
    </button>
  );

  const chip = (f: Filter, label: string) => (
    <button key={f} className={`chip ${filter === f ? 'active' : ''}`} aria-pressed={filter === f} onClick={() => go('vault', f)}>{label}</button>
  );
  const tab = (p: Page, label: string, Icon: typeof Key, badge = 0, active = page === p) => (
    <button className={`tabbar__item ${active || page === p ? 'active' : ''}`} aria-current={active || page === p ? 'page' : undefined} onClick={() => go(p, p === 'vault' ? 'all' : undefined)}>
      <Icon width={24} height={24} /><span>{label}</span>
      {badge > 0 && <span className="tabbar__badge">{badge}</span>}
    </button>
  );

  // Notes open in their own page, which reads and edits in place.
  const newNote = draft?.isNew && draft.entry.type === 'note' ? draft.entry : null;
  const note = newNote ?? (!draft && selected?.type === 'note' && !selected.deletedAt ? selected : null);

  // Like iOS, the tab bar shrinks while scrolling down and comes back on the way up.
  const tabbar = useRef<HTMLElement>(null);
  const lastTop = useRef(0);
  const onScroll = (e: React.UIEvent) => {
    const el = e.target as HTMLElement;
    if (!el.matches('.page, .items, .detail, .trash')) return;
    const top = Math.max(0, Math.min(el.scrollTop, el.scrollHeight - el.clientHeight));
    if (Math.abs(top - lastTop.current) < 8) return;
    tabbar.current?.classList.toggle('tabbar--small', top > lastTop.current && top > 40);
    lastTop.current = top;
  };

  const showDetail = page === 'vault' && (draft !== null || selected !== null);

  return (
    <div onScrollCapture={onScroll} className={`app ${showDetail ? 'app--detail' : ''} ${page !== 'vault' ? 'app--page' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar__brand"><Logo width={28} height={28} /> OneVault</div>
        <nav className="nav">
          <button className="search find__open" onClick={() => setSearching('')}><Search /> <span>Search everything</span></button>
          <button className={`nav__item ${page === 'today' ? 'active' : ''}`} onClick={() => go('today')}>
            <House /> <span>Home</span>
            {overdue > 0 && <span className="badge badge--warn">{overdue}</span>}
          </button>
          {navItem('all', 'All items', Grid, counts.all)}
          {navItem('favorites', 'Favorites', Star, counts.favorites)}
          <button className={`nav__item ${page === 'people' ? 'active' : ''}`} onClick={() => go('people')}>
            <Users /> <span>People</span>
            {peopleDue > 0 && <span className="badge badge--warn">{peopleDue}</span>}
          </button>
          <button className={`nav__item ${page === 'expenses' ? 'active' : ''}`} onClick={() => go('expenses')}><Wallet /> <span>Expenses</span></button>
          <div className="nav__heading">Types</div>
          {TYPES.map((t) => navItem(t, TYPE_META[t].plural, TYPE_META[t].Icon, counts[t]))}
          {navItem('subscriptions', 'Subscriptions', Refresh, subscriptions)}
          {folders.length > 0 && <div className="nav__heading">Folders</div>}
          {folders.map((f) => navItem(`folder:${f}`, f, Folder))}
          {tags.length > 0 && <div className="nav__heading">Tags</div>}
          {tags.map((t) => navItem(`tag:${t}`, t, Tag))}
          <div className="nav__heading">Tools</div>
          <button className={`nav__item ${page === 'calendar' ? 'active' : ''}`} onClick={() => go('calendar')}>
            <Calendar /> <span>Calendar</span>
          </button>
          <button className={`nav__item ${page === 'health' ? 'active' : ''}`} onClick={() => go('health')}>
            <Shield /> <span>Security check</span>
            {issues > 0 && <span className="badge badge--warn">{issues}</span>}
          </button>
          <button className={`nav__item ${page === 'assistant' ? 'active' : ''}`} onClick={() => go('assistant')}>
            <Spark /> <span>Assistant</span>
          </button>
          <button className={`nav__item ${page === 'codes' ? 'active' : ''}`} onClick={() => go('codes')}><Clock /> <span>Codes</span></button>
          <button className={`nav__item ${page === 'generator' ? 'active' : ''}`} onClick={() => go('generator')}><Dice /> <span>Generator</span></button>
          <button className={`nav__item ${page === 'settings' ? 'active' : ''}`} onClick={() => go('settings')}><Gear /> <span>Settings</span></button>
          {navItem('archive', 'Archive', Archive, counts.archive)}
          {navItem('trash', 'Trash', Trash, inTrash)}
        </nav>
        <div className="sidebar__footer">
          <div className={`sync sync--${status}`} title={email}>
            <Avatar email={email} />
            <span className="sync__text"><span className="sync__status"><span className="sync__dot" /> {STATUS_LABEL[status]}</span><span className="sync__email">{email}</span></span>
          </div>
          <button className="btn btn--ghost sidebar__lock" onClick={onLock}><Lock /> Lock</button>
          <button className="btn btn--ghost sidebar__lock" onClick={onAddUser}><Users /> Add user</button>
        </div>
      </aside>

      {page === 'generator' && <section className="page"><GeneratorPanel email={email} clipboardClearSeconds={data.settings.clipboardClearSeconds} /></section>}
      {page === 'codes' && <section className="page"><CodesPanel entries={data.entries} clipboardClearSeconds={data.settings.clipboardClearSeconds} onOpen={(id) => { go('vault', 'all'); setSelectedId(id); }} /></section>}
      {page === 'today' && <section className="page"><TodayPanel opening={opening} onSearch={() => setSearching('')}
        guide={<SetupGuide email={email} setup={data.settings.setup} hasLogin={data.entries.some((e) => e.type === 'login' && !e.deletedAt)} recoverable={!!data.settings.recovery && !data.settings.recovery.off} connected={assistant.items && assistant.links.length > 0} onOpenSettings={openSettings} onOpenAssistant={() => openAssistant('list')}
          onHide={() => onChange({ ...dataRef.current, settings: { ...dataRef.current.settings, setup: { ...dataRef.current.settings.setup, hidden: true } } })} />}
        entries={data.entries} people={people} list={assistant} health={health} no2fa={no2fa} breached={breached} money={data.settings.money} widgets={data.settings.widgets} onSaveWidgets={saveWidgets} clipboardClearSeconds={data.settings.clipboardClearSeconds}
        onTickLine={tickLine} onOpenPerson={openPerson} onOpenEntry={openEntry} onOpenDay={(day) => { go('calendar'); setStartDay(day); }} onOpenPage={go} onGo={go} /></section>}
      {page === 'calendar' && <section className="page"><CalendarPanel startDay={startDay} entries={data.entries} onOpenEntry={openEntry} onGo={go} people={people} onOpenPerson={openPerson} list={assistant} email={email} onOpenSettings={() => go('settings')} /></section>}
      {page === 'expenses' && (
        <section className="page">
          <ExpensesPanel opening={opening} entries={data.entries} settings={data.settings.money} onSettings={saveMoney} onGo={go} onOpenAssistant={() => go('assistant')}
            onChange={(change) => { dataRef.current = { ...dataRef.current, entries: change(dataRef.current.entries) }; onChange(dataRef.current); }} />
        </section>
      )}
      {page === 'people' && (
        <section className="page">
          <PeoplePanel entries={data.entries} list={assistant} clipboardClearSeconds={data.settings.clipboardClearSeconds} openId={personId} startNew={newPerson} onOpen={setPersonId}
            onChange={(change) => { dataRef.current = { ...dataRef.current, entries: change(dataRef.current.entries) }; onChange(dataRef.current); }}
            onSave={save} onDelete={remove} onOpenNote={openEntry} />
        </section>
      )}
      {page === 'health' && (
        <section className="page">
          <HealthPanel entries={data.entries} health={health} no2fa={no2fa} breached={breached} onBreached={setBreached} onOpen={(f) => go('vault', f)} onOpenGenerator={() => go('generator')} onOpenCodes={() => go('codes')} />
        </section>
      )}
      {page === 'assistant' && (
        <section className={`page ${assistantTab === 'chat' ? 'page--chat' : ''}`}>
          <AssistantPanel tab={assistantTab} onTab={setAssistantTab} chat={<ChatPanel settings={data.settings.ai} store={chatStore} host={chatHost} onSave={saveAi} />} list={assistant} onOpenTrash={() => go('vault', 'trash')} onEnableDrops={onEnableDrops} onMoveToVault={onMoveToVault} notesShared={!!data.settings.shareNotes} onOpenSettings={() => go('settings')} />
        </section>
      )}
      {page === 'settings' && (
        <section className="page">
          <SettingsPanel opening={opening} onShareNotes={onShareNotes} cloud={cloud} email={email} onLock={onLock} onSignOut={onSignOut} onAddUser={onAddUser} data={data} session={session} onChange={onChange} onChangePassword={onChangePassword} onDeleteAccount={onDeleteAccount} />
        </section>
      )}

      {page === 'vault' && (
        <>
          <section className="list">
            <header className="mobile-head">
              <h1>{filter === 'trash' ? 'Trash' : filter === 'archive' ? 'Archive' : 'Vault'}</h1>
              <span className={`sync sync--${status}`}><span className="sync__status small muted"><span className="sync__dot" /> {STATUS_LABEL[status]}</span></span>
              <button className="icon-btn" onClick={onLock} aria-label="Lock"><Lock /></button>
            </header>
            <div className="list__toolbar">
              <div className="search">
                <Search />
                <input ref={searchRef} placeholder="Search vault" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search vault" />
              </div>
              <div className="menu">
                <button className="btn btn--primary" onClick={() => setMenuOpen(!menuOpen)} aria-haspopup="menu" aria-expanded={menuOpen}>
                  <Plus /> New
                </button>
                {menuOpen && (
                  <>
                    <div className="menu__backdrop" onClick={() => setMenuOpen(false)} />
                    <div className="menu__list" role="menu">
                      {TYPES.filter((t) => t !== 'record').map((t) => {
                        const { label, Icon } = TYPE_META[t];
                        return <button key={t} role="menuitem" onClick={() => startNew(t)}><Icon /> {label}</button>;
                      })}
                      <button role="menuitem" onClick={() => startNew('record', 'person')}><Users /> Person</button>
                      <div className="menu__heading">More</div>
                      {Object.entries(RECORD_KINDS).filter(([k]) => k !== 'person' && k !== 'expense').map(([k, { label }]) => <button key={k} role="menuitem" onClick={() => startNew('record', k)}><Grid /> {label}</button>)}
                      <button role="menuitem" onClick={() => { setMenuOpen(false); importInput.current?.click(); }}><FileIcon /> Import notes</button>
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="chips">
              {chip('all', 'All')}
              {chip('favorites', 'Favorites')}
              {TYPES.map((t) => chip(t, TYPE_META[t].plural))}
              {chip('subscriptions', 'Subscriptions')}
              {tags.map((t) => chip(`tag:${t}`, `#${t}`))}
              {counts.archive > 0 && chip('archive', 'Archive')}
              {chip('trash', 'Trash')}
            </div>
            <input ref={importInput} type="file" accept=".md,.markdown,.txt,text/plain,text/markdown" multiple hidden aria-label="Notes to import" onChange={(e) => { importNotes([...(e.target.files ?? [])]); e.target.value = ''; }} />
            {inNotes && (
              <div className="folders">
                {folders.map((f) => <button key={f} className={`chip ${filter === `folder:${f}` ? 'active' : ''}`} aria-pressed={filter === `folder:${f}`} onClick={() => go('vault', filter === `folder:${f}` ? 'note' : `folder:${f}`)}><Folder width={14} height={14} /> {f}</button>)}
                <button className={`chip ${filter === 'todo' ? 'active' : ''}`} aria-pressed={filter === 'todo'} onClick={() => go('vault', filter === 'todo' ? 'note' : 'todo')}><Checklist width={14} height={14} /> To do</button>
                <button className={`chip ${filter === 'files' ? 'active' : ''}`} aria-pressed={filter === 'files'} onClick={() => go('vault', filter === 'files' ? 'note' : 'files')}><FileIcon width={14} height={14} /> Photos and files</button>
              </div>
            )}
            {filter.startsWith('folder:') && (folderName === null
              ? <div className="trash__bar"><button className="link" onClick={() => setFolderName(filter.slice(7))}>Rename folder</button><button className="link" onClick={() => renameFolder(filter.slice(7), '')}>Remove folder, keep notes</button></div>
              : (
                <form className="trash__bar" onSubmit={(e) => { e.preventDefault(); if (folderName.trim()) renameFolder(filter.slice(7), folderName.trim()); }}>
                  <input aria-label="Folder name" value={folderName} maxLength={60} autoFocus onChange={(e) => setFolderName(e.target.value)} />
                  <button className="btn btn--primary">Save</button>
                </form>
              ))}
            {asking.map((c) => (
              <div key={c.id} className="alert"><Warn /><div><strong>{c.name}</strong> {c.opened_at ? 'opened your vault with emergency access.' : `asked for emergency access${opensAt(c)! > Date.now() ? ` and gets in on ${new Date(opensAt(c)!).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ' and can open your vault now'}.`}{' '}
                <button className="link" onClick={() => cloud.refuseEmergency(c.id).then(() => { setAsking((a) => a.filter((x) => x.id !== c.id)); toast.show('Refused'); }, (e: Error) => toast.show(e.message))}>Refuse</button></div></div>
            ))}
            {picked && (
              <BulkBar count={chosen.length} archived={filter === 'archive'} onAll={() => setPicked(new Set(visible.map((e) => e.id)))} onDone={() => setPicked(null)}
                onArchive={() => (filter === 'archive' ? bulk('back in your vault', () => ({ archivedAt: undefined }), (e) => ({ archivedAt: e.archivedAt })) : bulk('archived', () => ({ archivedAt: Date.now() }), () => ({ archivedAt: undefined })))}
                onFavorite={() => bulk('added to favorites', () => ({ favorite: true }), (e) => ({ favorite: e.favorite }))}
                onTag={(tag) => bulk('tagged', (e) => ({ tags: parseTags([...e.tags, tag].join(',')) }), (e) => ({ tags: e.tags }))}
                onDelete={() => { chosen.forEach(stopSharing); bulk('moved to trash', () => ({ deletedAt: Date.now() }), () => ({ deletedAt: undefined })); }} />
            )}
            <div className="list__bar">
              {filter !== 'trash' && !picked && visible.length > 1 && <button className="link small" onClick={() => { setDraft(null); setSelectedId(null); setPicked(new Set()); }}>Select</button>}
              {filter in HEALTH_TITLES && <span className="row-inline"><Warn width={14} height={14} /> {HEALTH_TITLES[filter as HealthFilter]}</span>}
              <select className="list__sort" aria-label="Sort items" value={sort} onChange={(e) => { (inNotes ? setNoteSort : setItemSort)(e.target.value as Sort); localStorage.setItem(inNotes ? NOTE_SORT_KEY : SORT_KEY, e.target.value); }}>
                {(Object.keys(SORTS) as Sort[]).map((s) => <option key={s} value={s}>{SORTS[s]}</option>)}
              </select>
            </div>
            {filter === 'trash' ? (
              <TrashList data={data} entries={visible} shared={trashedShared} list={assistant} onChange={onChange} onOpen={(id) => { setDraft(null); setSelectedId(id); }} />
            ) : visible.length + shared.length === 0 ? (
              <div className="empty">
                {counts.all === 0 && filter !== 'archive' ? (
                  <>
                    <Shield width={40} height={40} />
                    <h3>Nothing saved yet</h3>
                    <p className="muted">Save a password, card or note whenever you like.</p>
                    <button className="btn btn--primary" onClick={() => startNew('login')}><Plus /> Save a password</button>
                  </>
                ) : (
                  <>{query && <button className="btn" onClick={() => setSearching(query)}><Search /> Search everything</button>}<p className="muted">{query ? 'No matching items.' : filter in HEALTH_TITLES ? 'Nothing to fix here. Nice work.' : filter === 'subscriptions' ? 'No subscriptions saved. Tap New, then Subscription, to add one.' : 'Nothing here yet.'}</p></>
                )}
              </div>
            ) : inNotes && !shared.length && !picked ? (
              <NoteList notes={visible as NoteEntry[]} by={sort === 'name' ? null : sort === 'created' ? 'createdAt' : 'updatedAt'} query={query} selectedId={draft?.isNew ? null : selectedId} showFolder={!filter.startsWith('folder:')} onOpen={(id) => { setDraft(null); setSelectedId(id); }} />
            ) : (
              <ul className="items" key={filter}>
                {!picked && shared.map((i) => (
                  <li key={i.id}>
                    <button className="item" onClick={() => go(i.kind === 'reminder' ? 'calendar' : 'assistant')}>
                      <span className="avatar avatar--login"><Spark /></span>
                      <span className="item__text">
                        <span className="item__title">{i.title}</span>
                        <span className={`item__sub ${isOverdue(i) ? 'danger' : ''}`}>
                          {i.kind === 'note' ? 'Shared with assistants' : i.due_at ? `Reminder · ${isOverdue(i) ? 'overdue, ' : ''}${new Date(i.due_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'Reminder'}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
                {visible.map((e) => {
                  const Icon = typeIcon(e);
                  if (picked) {
                    return (
                      <li key={e.id}>
                        <label className="item item--pick">
                          <input type="checkbox" checked={picked.has(e.id)} onChange={() => setPicked((p) => { const n = new Set(p); if (!n.delete(e.id)) n.add(e.id); return n; })} />
                          <span className="item__text"><span className="item__title">{e.title}</span><span className="item__sub">{(filter === 'subscriptions' ? subscriptionLine(e) : subtitle(e)) || typeLabel(e)}</span></span>
                        </label>
                      </li>
                    );
                  }
                  return (
                    <li key={e.id}>
                      <button className={`item ${selectedId === e.id && !draft?.isNew ? 'active' : ''}`} onClick={() => { if (isPerson(e) && !e.deletedAt && !e.archivedAt) return openPerson(e.id); setDraft(null); setSelectedId(e.id); }}>
                        <span className={`avatar avatar--${e.type}`}><Icon /></span>
                        <span className="item__text">
                          <span className="item__title">{e.title}</span>
                          <span className="item__sub">{(filter === 'subscriptions' ? subscriptionLine(e) : subtitle(e)) || typeLabel(e)}</span>
                        </span>
                        {e.favorite && <Star filled className="item__star" width={14} height={14} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="detail">
            {note ? (
              <NotePage
                key={note.id}
                cloud={cloud}
                note={note}
                isNew={newNote !== null}
                notes={liveNotes}
                folders={folders}
                clipboardClearSeconds={data.settings.clipboardClearSeconds}
                onWrite={(change, options) => writeNote(note, change, options)}
                onEditDetails={() => setDraft({ entry: note, isNew: false })}
                onDelete={() => remove(note)}
                onDuplicate={() => duplicate(note)}
                onArchive={() => archive(note)}
                onOpenNote={(id) => { setDraft(null); setSelectedId(id); }}
                onBack={() => { setDraft(null); setSelectedId(null); }}
              />
            ) : draft ? (
              <EntryEditor cloud={cloud} key={draft.entry.id} initial={draft.entry} isNew={draft.isNew} knownTags={tags} folders={folders} onSave={save} onCancel={() => setDraft(null)} />
            ) : selected ? (
              <EntryDetail
                cloud={cloud}
                key={selected.id}
                entry={selected}
                health={health}
                breached={!!breached?.has(selected.id)}
                clipboardClearSeconds={data.settings.clipboardClearSeconds}
                onEdit={() => setDraft({ entry: selected, isNew: false })}
                onDelete={() => remove(selected)}
                onRestore={() => restore(selected)}
                onDuplicate={() => duplicate(selected)}
                onArchive={() => archive(selected)}
                onShares={(shares) => patch(selected.id, { shares })}
                onToggleLine={(line) => patch(selected.id, { notes: toggleNoteLine(selected.notes, line) })}
                onToggleFavorite={() => patch(selected.id, { favorite: !selected.favorite })}
                onBack={() => setSelectedId(null)}
              />
            ) : (
              <div className="empty detail__empty">
                <Logo width={48} height={48} />
                <p className="muted">Select an item to view it.</p>
              </div>
            )}
          </section>
        </>
      )}

      {!showDetail && !(page === 'assistant' && assistantTab === 'chat') && <CreateMenu onChat={() => openAssistant('chat')} onCreate={create} onPhotos={savePhotos} />}
      {searching !== null && (
        <SearchDialog initial={searching} entries={data.entries} items={assistant.items} clipboardClearSeconds={data.settings.clipboardClearSeconds} subtitle={subtitle} onOpenEntry={openFound}
          onOpenItem={(i) => { if (i.due_at) { go('calendar'); setStartDay(dayKey(new Date(i.due_at))); } else openAssistant('list'); }}
          onOpenPlace={(p) => (p.page === 'assistant' ? openAssistant('section' in p ? 'chat' : 'list') : 'section' in p ? openSettings(p.section) : go(p.page))} onClose={() => setSearching(null)} />
      )}
      <nav ref={tabbar} className="tabbar" aria-label="Main">
        {tab('today', 'Home', House, overdue, page === 'calendar' || page === 'expenses')}
        {tab('vault', 'Vault', Grid)}
        {tab('people', 'People', Users, peopleDue)}
        {tab('assistant', 'Assistant', Spark)}
        {tab('health', 'Security', Shield, issues)}
        {tab('settings', 'Settings', Gear)}
      </nav>
    </div>
  );
}
