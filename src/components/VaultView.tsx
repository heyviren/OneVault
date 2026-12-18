import { useMemo, useState } from 'react';
import type { Entry, EntryType, VaultData } from '../lib/types';
import { emptyEntry } from '../lib/types';
import type { Session } from '../lib/vault';
import type { SyncStatus } from '../App';
import { analyzeHealth, hostOf } from '../lib/health';
import { EntryDetail } from './EntryDetail';
import { EntryEditor } from './EntryEditor';
import { GeneratorPanel } from './GeneratorPanel';
import { SettingsPanel } from './SettingsPanel';
import { TYPE_META } from './typeMeta';
import { Card, Dice, Gear, Grid, Key, Lock, LogOut, Logo, Note, Plus, Search, Shield, Star, Warn } from './Icons';

type Filter = 'all' | 'favorites' | EntryType | 'weak' | 'reused';
type Page = 'vault' | 'generator' | 'settings';

interface Props {
  data: VaultData;
  session: Session;
  email: string;
  status: SyncStatus;
  onChange: (d: VaultData) => void;
  onLock: () => void;
  onSignOut: () => void;
  onChangePassword: (s: Session, newPassword: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

const STATUS_LABEL: Record<SyncStatus, string> = { synced: 'Synced', saving: 'Saving…', offline: 'Offline · will retry' };

export function VaultView({ data, session, email, status, onChange, onLock, onSignOut, onChangePassword, onDeleteAccount }: Props) {
  const [page, setPage] = useState<Page>('vault');
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ entry: Entry; isNew: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const health = useMemo(() => analyzeHealth(data.entries), [data.entries]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, favorites: 0, login: 0, card: 0, note: 0, weak: health.weak.size, reused: health.reused.size };
    for (const e of data.entries) {
      c.all++;
      c[e.type]++;
      if (e.favorite) c.favorites++;
    }
    return c;
  }, [data.entries, health]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.entries
      .filter((e) => {
        switch (filter) {
          case 'all': return true;
          case 'favorites': return e.favorite;
          case 'weak': return health.weak.has(e.id);
          case 'reused': return health.reused.has(e.id);
          default: return e.type === filter;
        }
      })
      .filter((e) => {
        if (!q) return true;
        const hay = [e.title, e.notes, e.type === 'login' ? `${e.username} ${e.url}` : '', e.type === 'card' ? e.cardholder : '']
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  }, [data.entries, filter, query, health]);

  const selected = data.entries.find((e) => e.id === selectedId) ?? null;

  const save = (entry: Entry) => {
    const stamped = { ...entry, title: entry.title.trim() || 'Untitled', updatedAt: Date.now() };
    const exists = data.entries.some((e) => e.id === entry.id);
    onChange({ ...data, entries: exists ? data.entries.map((e) => (e.id === entry.id ? stamped : e)) : [...data.entries, stamped] });
    setDraft(null);
    setSelectedId(entry.id);
  };

  const remove = (id: string) => {
    onChange({ ...data, entries: data.entries.filter((e) => e.id !== id), deleted: { ...data.deleted, [id]: Date.now() } });
    setSelectedId(null);
    setDraft(null);
  };

  const toggleFavorite = (entry: Entry) =>
    onChange({ ...data, entries: data.entries.map((e) => (e.id === entry.id ? { ...e, favorite: !e.favorite } : e)) });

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

  const navItem = (f: Filter, label: string, Icon: typeof Key, tone?: 'warn') => (
    <button className={`nav__item ${page === 'vault' && filter === f ? 'active' : ''}`} onClick={() => go('vault', f)}>
      <Icon /> <span>{label}</span>
      {counts[f] > 0 && <span className={`badge ${tone === 'warn' ? 'badge--warn' : ''}`}>{counts[f]}</span>}
    </button>
  );

  const showDetail = page === 'vault' && (draft !== null || selected !== null);

  return (
    <div className={`app ${showDetail ? 'app--detail' : ''} ${page !== 'vault' ? 'app--page' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar__brand"><Logo width={28} height={28} /> OneVault</div>
        <nav className="nav">
          {navItem('all', 'All items', Grid)}
          {navItem('favorites', 'Favorites', Star)}
          <div className="nav__heading">Types</div>
          {navItem('login', 'Logins', Key)}
          {navItem('card', 'Cards', Card)}
          {navItem('note', 'Secure notes', Note)}
          <div className="nav__heading">Security</div>
          {navItem('weak', 'Weak', Warn, 'warn')}
          {navItem('reused', 'Reused', Shield, 'warn')}
          <div className="nav__heading">Tools</div>
          <button className={`nav__item ${page === 'generator' ? 'active' : ''}`} onClick={() => go('generator')}><Dice /> <span>Generator</span></button>
          <button className={`nav__item ${page === 'settings' ? 'active' : ''}`} onClick={() => go('settings')}><Gear /> <span>Settings</span></button>
        </nav>
        <div className="sidebar__footer">
          <div className={`sync sync--${status}`} title={email}>
            <span className="sync__dot" />
            <span className="sync__text"><span>{STATUS_LABEL[status]}</span><span className="sync__email">{email}</span></span>
          </div>
          <button className="btn btn--ghost sidebar__lock" onClick={onLock}><Lock /> Lock</button>
          <button className="btn btn--ghost sidebar__lock" onClick={onSignOut}><LogOut /> Sign out</button>
        </div>
      </aside>

      {page === 'generator' && <section className="page"><GeneratorPanel clipboardClearSeconds={data.settings.clipboardClearSeconds} /></section>}
      {page === 'settings' && (
        <section className="page">
          <SettingsPanel data={data} session={session} onChange={onChange} onChangePassword={onChangePassword} onDeleteAccount={onDeleteAccount} />
        </section>
      )}

      {page === 'vault' && (
        <>
          <section className="list">
            <div className="list__toolbar">
              <div className="search">
                <Search />
                <input placeholder="Search vault" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search vault" />
              </div>
              <div className="menu">
                <button className="btn btn--primary" onClick={() => setMenuOpen(!menuOpen)} aria-haspopup="menu" aria-expanded={menuOpen}>
                  <Plus /> New
                </button>
                {menuOpen && (
                  <>
                    <div className="menu__backdrop" onClick={() => setMenuOpen(false)} />
                    <div className="menu__list" role="menu">
                      {(Object.keys(TYPE_META) as EntryType[]).map((t) => {
                        const { label, Icon } = TYPE_META[t];
                        return <button key={t} role="menuitem" onClick={() => startNew(t)}><Icon /> {label}</button>;
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
            {visible.length === 0 ? (
              <div className="empty">
                {data.entries.length === 0 ? (
                  <>
                    <Shield width={40} height={40} />
                    <h3>Your vault is empty</h3>
                    <p className="muted">Add your first login, card or secure note.</p>
                    <button className="btn btn--primary" onClick={() => startNew('login')}><Plus /> Add a login</button>
                  </>
                ) : (
                  <p className="muted">{filter === 'weak' || filter === 'reused' ? 'Nothing to fix here. Nice work.' : 'No matching items.'}</p>
                )}
              </div>
            ) : (
              <ul className="items">
                {visible.map((e) => {
                  const { Icon } = TYPE_META[e.type];
                  const sub = e.type === 'login' ? e.username || hostOf(e.url) : e.type === 'card' ? (e.number ? `•••• ${e.number.replace(/\s/g, '').slice(-4)}` : e.cardholder) : e.notes.split('\n')[0];
                  return (
                    <li key={e.id}>
                      <button className={`item ${selectedId === e.id && !draft?.isNew ? 'active' : ''}`} onClick={() => { setDraft(null); setSelectedId(e.id); }}>
                        <span className={`avatar avatar--${e.type}`}><Icon /></span>
                        <span className="item__text">
                          <span className="item__title">{e.title}</span>
                          <span className="item__sub">{sub || TYPE_META[e.type].label}</span>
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
              <EntryEditor key={draft.entry.id} initial={draft.entry} isNew={draft.isNew} onSave={save} onCancel={() => setDraft(null)} />
            ) : selected ? (
              <EntryDetail
                key={selected.id}
                entry={selected}
                health={health}
                clipboardClearSeconds={data.settings.clipboardClearSeconds}
                onEdit={() => setDraft({ entry: selected, isNew: false })}
                onDelete={() => remove(selected.id)}
                onToggleFavorite={() => toggleFavorite(selected)}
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
    </div>
  );
}
