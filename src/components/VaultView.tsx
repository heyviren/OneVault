import { useEffect, useMemo, useRef, useState } from 'react';
import { deleteForever, duplicateEntry, parseNoteLines, prepareForSave, searchText, toggleNoteLine } from '../lib/entries';
import type { Entry, EntryType, VaultData } from '../lib/types';
import { emptyEntry } from '../lib/types';
import type { Session } from '../lib/vault';
import type { DropKey } from '../lib/dropbox';
import type { Cloud } from '../lib/cloud';
import { missingTwoFactor } from '../lib/twofa';
import type { SyncStatus } from '../App';
import { analyzeHealth, hostOf } from '../lib/health';
import { isOverdue, type AssistantItem } from '../lib/assistant';
import { useAssistantItems } from '../lib/useAssistantItems';
import { AssistantPanel } from './AssistantPanel';
import { CalendarPanel } from './CalendarPanel';
import { TrashList } from './TrashList';
import { Avatar } from './Avatar';
import { EntryDetail } from './EntryDetail';
import { EntryEditor } from './EntryEditor';
import { GeneratorPanel } from './GeneratorPanel';
import { HealthPanel, type HealthFilter } from './HealthPanel';
import { SettingsPanel } from './SettingsPanel';
import { useToast } from './Toast';
import { TYPE_META } from './typeMeta';
import { Calendar, Dice, Gear, Grid, Key, Lock, Logo, Plus, Search, Shield, Spark, Star, Tag, Trash, Users, Warn } from './Icons';

type Filter = 'all' | 'favorites' | 'trash' | EntryType | HealthFilter | `tag:${string}`;
type Page = 'vault' | 'calendar' | 'health' | 'assistant' | 'generator' | 'settings';
type Sort = 'name' | 'updated' | 'created';

const SORTS: Record<Sort, string> = { name: 'Name', updated: 'Recently changed', created: 'Recently added' };
const SORT_KEY = 'onevault-sort';
const HEALTH_TITLES: Record<HealthFilter, string> = {
  weak: 'Weak passwords', reused: 'Reused passwords', old: 'Old passwords', expiring: 'Expiring soon', breached: 'Breached passwords', no2fa: 'Two-factor codes available',
};
const TYPES = Object.keys(TYPE_META) as EntryType[];

function subtitle(e: Entry): string {
  switch (e.type) {
    case 'login': return e.username || hostOf(e.url);
    case 'card': return e.number ? `•••• ${e.number.replace(/\s/g, '').slice(-4)}` : e.cardholder;
    case 'note': return e.concealed ? 'Hidden note' : parseNoteLines(e.notes)[0].text;
    case 'identity': return e.fullName || e.documentType;
    case 'bank': return e.bankName || e.accountHolder;
  }
}

interface Props {
  cloud: Cloud;
  data: VaultData;
  session: Session;
  email: string;
  status: SyncStatus;
  onChange: (d: VaultData) => void;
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
  // Notifications open the app at #calendar.
  const [page, setPage] = useState<Page>(() => (location.hash === '#calendar' ? 'calendar' : 'vault'));
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ entry: Entry; isNew: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sort, setSort] = useState<Sort>(() => {
    const saved = localStorage.getItem(SORT_KEY);
    return saved && saved in SORTS ? (saved as Sort) : 'name';
  });
  const [breached, setBreached] = useState<Set<string> | null>(null);
  const assistant = useAssistantItems(cloud);
  const overdue = (assistant.items ?? []).filter((i) => isOverdue(i)).length;
  const { reload } = assistant;
  useEffect(() => {
    if (location.hash === '#calendar') history.replaceState(null, '', location.pathname);
    const onMessage = (e: MessageEvent) => {
      if (e.data !== 'open-calendar') return;
      setPage('calendar');
      setDraft(null);
      reload();
    };
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage);
  }, [reload]);
  const searchRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  // Press "/" or Ctrl/Cmd+K to search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input, textarea, select');
      if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) {
        if (!searchRef.current) return;
        e.preventDefault();
        searchRef.current.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const health = useMemo(() => analyzeHealth(data.entries), [data.entries]);

  const no2fa = useMemo(() => missingTwoFactor(data.entries), [data.entries]);

  const counts = useMemo(() => {
    const c = { all: 0, favorites: 0, trash: 0, login: 0, card: 0, note: 0, identity: 0, bank: 0 };
    for (const e of data.entries) {
      if (e.deletedAt) {
        c.trash++;
        continue;
      }
      c.all++;
      c[e.type]++;
      if (e.favorite) c.favorites++;
    }
    return c;
  }, [data.entries]);

  const tags = useMemo(
    () => [...new Set(data.entries.filter((e) => !e.deletedAt).flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b)),
    [data.entries],
  );
  const issues = new Set([...health.weak, ...health.reused, ...health.old, ...health.expiring, ...(breached ?? [])]).size;

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.entries
      .filter((e) => {
        if (!!e.deletedAt !== (filter === 'trash')) return false;
        if (filter.startsWith('tag:')) return e.tags.includes(filter.slice(4));
        switch (filter) {
          case 'trash': return true;
          case 'all': return true;
          case 'favorites': return e.favorite;
          case 'weak': return health.weak.has(e.id);
          case 'reused': return health.reused.has(e.id);
          case 'old': return health.old.has(e.id);
          case 'expiring': return health.expiring.has(e.id);
          case 'no2fa': return no2fa.has(e.id);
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
    onChange({ ...data, entries: data.entries.map((e) => (e.id === id ? ({ ...e, ...change, updatedAt: Date.now() } as Entry) : e)) });

  const remove = (entry: Entry) => {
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

  const startNew = (type: EntryType) => {
    setMenuOpen(false);
    setPage('vault');
    setDraft({ entry: emptyEntry(type), isNew: true });
  };

  const go = (p: Page, f?: Filter) => {
    setPage(p);
    if (f) setFilter(f);
    setDraft(null);
    setSelectedId(null);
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
  const tab = (p: Page, label: string, Icon: typeof Key, badge = 0) => (
    <button className={`tabbar__item ${page === p ? 'active' : ''}`} aria-current={page === p ? 'page' : undefined} onClick={() => go(p, p === 'vault' ? 'all' : undefined)}>
      <Icon width={24} height={24} /><span>{label}</span>
      {badge > 0 && <span className="tabbar__badge">{badge}</span>}
    </button>
  );

  const showDetail = page === 'vault' && (draft !== null || selected !== null);

  return (
    <div className={`app ${showDetail ? 'app--detail' : ''} ${page !== 'vault' ? 'app--page' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar__brand"><Logo width={28} height={28} /> OneVault</div>
        <nav className="nav">
          {navItem('all', 'All items', Grid, counts.all)}
          {navItem('favorites', 'Favorites', Star, counts.favorites)}
          <div className="nav__heading">Types</div>
          {TYPES.map((t) => navItem(t, TYPE_META[t].plural, TYPE_META[t].Icon, counts[t]))}
          {tags.length > 0 && <div className="nav__heading">Tags</div>}
          {tags.map((t) => navItem(`tag:${t}`, t, Tag))}
          <div className="nav__heading">Tools</div>
          <button className={`nav__item ${page === 'calendar' ? 'active' : ''}`} onClick={() => go('calendar')}>
            <Calendar /> <span>Calendar</span>
            {overdue > 0 && <span className="badge badge--warn">{overdue}</span>}
          </button>
          <button className={`nav__item ${page === 'health' ? 'active' : ''}`} onClick={() => go('health')}>
            <Shield /> <span>Security check</span>
            {issues > 0 && <span className="badge badge--warn">{issues}</span>}
          </button>
          <button className={`nav__item ${page === 'assistant' ? 'active' : ''}`} onClick={() => go('assistant')}>
            <Spark /> <span>Assistant</span>
          </button>
          <button className={`nav__item ${page === 'generator' ? 'active' : ''}`} onClick={() => go('generator')}><Dice /> <span>Generator</span></button>
          <button className={`nav__item ${page === 'settings' ? 'active' : ''}`} onClick={() => go('settings')}><Gear /> <span>Settings</span></button>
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
      {page === 'calendar' && <section className="page"><CalendarPanel list={assistant} email={email} onOpenSettings={() => go('settings')} /></section>}
      {page === 'health' && (
        <section className="page">
          <HealthPanel entries={data.entries} health={health} no2fa={no2fa} breached={breached} onBreached={setBreached} onOpen={(f) => go('vault', f)} onOpenGenerator={() => go('generator')} />
        </section>
      )}
      {page === 'assistant' && (
        <section className="page">
          <AssistantPanel list={assistant} onOpenTrash={() => go('vault', 'trash')} onEnableDrops={onEnableDrops} onMoveToVault={onMoveToVault} notesShared={!!data.settings.shareNotes} onOpenSettings={() => go('settings')} />
        </section>
      )}
      {page === 'settings' && (
        <section className="page">
          <SettingsPanel onShareNotes={onShareNotes} cloud={cloud} email={email} onLock={onLock} onSignOut={onSignOut} onAddUser={onAddUser} data={data} session={session} onChange={onChange} onChangePassword={onChangePassword} onDeleteAccount={onDeleteAccount} />
        </section>
      )}

      {page === 'vault' && (
        <>
          <section className="list">
            <header className="mobile-head">
              <h1>{filter === 'trash' ? 'Trash' : 'Vault'}</h1>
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
                      {TYPES.map((t) => {
                        const { label, Icon } = TYPE_META[t];
                        return <button key={t} role="menuitem" onClick={() => startNew(t)}><Icon /> {label}</button>;
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="chips">
              {chip('all', 'All')}
              {chip('favorites', 'Favorites')}
              {TYPES.map((t) => chip(t, TYPE_META[t].plural))}
              {tags.map((t) => chip(`tag:${t}`, `#${t}`))}
              {chip('trash', 'Trash')}
            </div>
            <div className="list__bar">
              {filter in HEALTH_TITLES && <span className="row-inline"><Warn width={14} height={14} /> {HEALTH_TITLES[filter as HealthFilter]}</span>}
              <select className="list__sort" aria-label="Sort items" value={sort} onChange={(e) => { setSort(e.target.value as Sort); localStorage.setItem(SORT_KEY, e.target.value); }}>
                {(Object.keys(SORTS) as Sort[]).map((s) => <option key={s} value={s}>{SORTS[s]}</option>)}
              </select>
            </div>
            {filter === 'trash' ? (
              <TrashList data={data} entries={visible} shared={trashedShared} list={assistant} onChange={onChange} onOpen={(id) => { setDraft(null); setSelectedId(id); }} />
            ) : visible.length + shared.length === 0 ? (
              <div className="empty">
                {counts.all === 0 ? (
                  <>
                    <Shield width={40} height={40} />
                    <h3>Your vault is empty</h3>
                    <p className="muted">Add your first login, card or secure note.</p>
                    <button className="btn btn--primary" onClick={() => startNew('login')}><Plus /> Add a login</button>
                  </>
                ) : (
                  <p className="muted">{query ? 'No matching items.' : filter in HEALTH_TITLES ? 'Nothing to fix here. Nice work.' : 'Nothing here yet.'}</p>
                )}
              </div>
            ) : (
              <ul className="items">
                {shared.map((i) => (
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
                  const { Icon } = TYPE_META[e.type];
                  return (
                    <li key={e.id}>
                      <button className={`item ${selectedId === e.id && !draft?.isNew ? 'active' : ''}`} onClick={() => { setDraft(null); setSelectedId(e.id); }}>
                        <span className={`avatar avatar--${e.type}`}><Icon /></span>
                        <span className="item__text">
                          <span className="item__title">{e.title}</span>
                          <span className="item__sub">{subtitle(e) || TYPE_META[e.type].label}</span>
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
            {draft ? (
              <EntryEditor cloud={cloud} key={draft.entry.id} initial={draft.entry} isNew={draft.isNew} knownTags={tags} onSave={save} onCancel={() => setDraft(null)} />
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

      <nav className="tabbar" aria-label="Main">
        {tab('vault', 'Vault', Grid)}
        {tab('calendar', 'Calendar', Calendar, overdue)}
        {tab('assistant', 'Assistant', Spark)}
        {tab('health', 'Security', Shield, issues)}
        {tab('settings', 'Settings', Gear)}
      </nav>
    </div>
  );
}
