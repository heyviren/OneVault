import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { dayKey } from '../lib/calendar';
import { downloadText } from '../lib/download';
import { CATEGORIES, EXPENSE_KINDS, type NewExpense } from '../lib/expenseData';
import {
  categoryOf, cents, CURRENCIES, expensesFromCsv, expensesToCsv, isExpense, kindOf, liveExpenses, mainCurrency, makeExpense, merchantKey, money, monthOf, monthReport, monthTotals,
  parseAmount, possibleRepeats, repeatingPayments, shiftMonth, spent, vaultFull, withoutRepeats, type ExpenseEntry, type Repeating,
} from '../lib/expenses';
import { emptyEntry, type Entry, type MoneySettings, type RecordEntry } from '../lib/types';
import { DaySwitch, type HomePage } from './DaySwitch';
import { ExpenseForm } from './ExpenseForm';
import { Back, Copy, Plus, Search } from './Icons';
import { showDay } from './PersonCard';
import { useToast } from './Toast';

const PAGE = 60;
const PROMPT = 'Look through my bank, card and shop emails from the last 7 days and add every payment to OneVault with add_expenses. Skip failed payments, offers and bills I have not paid yet.';
const monthName = (month: string, options: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => showDay(`${month}-15`, options);

/** How full a budget is. The words beside it say the same, so colour is never the only sign. */
export function Meter({ value, max, plain }: { value: number; max: number; plain?: boolean }) {
  const share = max > 0 ? value / max : 0;
  return <span className="meter" data-level={plain ? 'ok' : share > 1 ? 'over' : share >= 0.8 ? 'near' : 'ok'} aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} /></span>;
}

interface Props {
  /** Set to start a new expense, or to open the one with this id. */
  opening: { id?: string } | null;
  entries: Entry[];
  settings: MoneySettings | undefined;
  onChange: (change: (entries: Entry[]) => Entry[]) => void;
  onSettings: (change: (m: MoneySettings) => MoneySettings) => void;
  onGo: (p: HomePage) => void;
  onOpenAssistant: () => void;
}

export function ExpensesPanel({ opening, entries, settings, onChange, onSettings, onGo, onOpenAssistant }: Props) {
  const toast = useToast();
  const today = dayKey(new Date());
  const all = useMemo(() => liveExpenses(entries), [entries]);
  const main = useMemo(() => mainCurrency(settings, all), [settings, all]);
  const currencies = useMemo(() => [...new Set([main, ...all.map((e) => e.fields.currency)])], [main, all]);
  const [chosenCurrency, setCurrency] = useState<string | null>(null);
  const currency = chosenCurrency && currencies.includes(chosenCurrency) ? chosenCurrency : main;
  const [month, setMonth] = useState(monthOf(today));
  const [day, setDay] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [account, setAccount] = useState('');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [editing, setEditing] = useState<ExpenseEntry | null>(null);
  const [budgeting, setBudgeting] = useState(false);
  const [statement, setStatement] = useState<{ text: string; monthFirst?: boolean } | null>(null);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const report = useMemo(() => monthReport(all, month, currency, settings, today), [all, month, currency, settings, today]);
  const months = useMemo(() => monthTotals(all, currency, monthOf(today) > month ? (shiftMonth(month, 5) < monthOf(today) ? shiftMonth(month, 2) : monthOf(today)) : month), [all, currency, month, today]);
  const repeating = useMemo(() => repeatingPayments(entries, today), [entries, today]);
  const pairs = useMemo(() => possibleRepeats(all), [all]);
  const accounts = useMemo(() => [...new Set(all.map((e) => e.fields.account).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [all]);
  const usedCategories = useMemo(() => [...new Set([...all.map(categoryOf), ...Object.keys(settings?.budgets ?? {})])], [all, settings]);
  const full = useMemo(() => vaultFull(entries), [entries]);

  const amount = (n: number, short = false) => money(n, currency, short);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all
    .filter((e) => {
      // A search looks through every month.
      if (words.length) { const text = `${e.title} ${e.notes} ${categoryOf(e)} ${e.fields.account ?? ''} ${e.fields.amount} ${EXPENSE_KINDS[kindOf(e)] ?? ''}`.toLowerCase(); if (!words.every((w) => text.includes(w))) return false; }
      else if (monthOf(e.fields.day) !== month || e.fields.currency !== currency || (day !== null && Number(e.fields.day.slice(8)) !== day)) return false;
      return (!category || (categoryOf(e) === category && spent(e) !== 0)) && (!account || e.fields.account === account);
    })
    .sort((a, b) => b.fields.day.localeCompare(a.fields.day) || b.createdAt - a.createdAt);
  const byDay = new Map<string, ExpenseEntry[]>();
  for (const e of shown.slice(0, limit)) byDay.set(e.fields.day, [...(byDay.get(e.fields.day) ?? []), e]);

  const show = (to: string) => { setMonth(to); setDay(null); setHover(null); setLimit(PAGE); };
  const patch = (ids: string[], change: (e: ExpenseEntry) => Partial<ExpenseEntry>) => {
    const set = new Set(ids);
    onChange((list) => list.map((e) => (set.has(e.id) && isExpense(e) ? { ...e, ...change(e), updatedAt: Math.max(Date.now(), e.updatedAt + 1) } : e)));
  };
  const trash = (ids: string[], done: string) => {
    patch(ids, () => ({ deletedAt: Date.now() }));
    toast.show(done, { label: 'Undo', run: () => patch(ids, () => ({ deletedAt: undefined })) });
  };

  const add = () => {
    setBudgeting(false);
    const blank = makeExpense({ merchant: '', amount: 0, currency, day: month === monthOf(today) ? today : `${month}-01`, kind: 'expense' }, settings);
    setEditing({ ...blank, fields: { ...blank.fields, amount: '', category: '' } });
  };
  useEffect(() => {
    if (!opening) return;
    const found = opening.id && all.find((e) => e.id === opening.id);
    if (found) {
      setMonth(monthOf(found.fields.day));
      setCurrency(found.fields.currency);
      setEditing(found);
    } else if (!opening.id) add();
    // Only when asked to, not whenever the expenses change.
  }, [opening]);
  const save = (e: ExpenseEntry, { always, rest }: { always: boolean; rest?: { amount: number; category: string } }) => {
    const now = Date.now();
    const found = all.some((x) => x.id === e.id);
    const stamped = { ...e, updatedAt: Math.max(now, e.updatedAt + 1) };
    const part = rest && { ...e, id: crypto.randomUUID(), createdAt: now, updatedAt: now, fields: { ...e.fields, amount: String(rest.amount), category: rest.category } };
    onChange((list) => [...(found ? list.map((x) => (x.id === e.id ? stamped : x)) : [...list, stamped]), ...(part ? [part] : [])]);
    if (always) {
      const key = merchantKey(e.title);
      onSettings((m) => ({ ...m, rules: { ...m.rules, [key]: categoryOf(e) } }));
      const others = all.filter((x) => x.id !== e.id && merchantKey(x.title) === key && categoryOf(x) !== categoryOf(e)).map((x) => x.id);
      if (others.length) patch(others, (x) => ({ fields: { ...x.fields, category: categoryOf(e) } }));
    }
    setEditing(null);
    if (!found) show(monthOf(e.fields.day));
    toast.show(rest ? 'Split in two' : 'Saved');
  };

  const saveBudgets = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = new FormData(ev.currentTarget);
    const read = (name: string) => { const text = String(form.get(name) ?? '').trim(); const n = text ? parseAmount(text) : 0; return n === null || n < 0 ? null : Math.round(n * 100); };
    const budget = read('total');
    const budgets: Record<string, number> = {};
    for (const c of new Set<string>([...CATEGORIES, ...usedCategories])) {
      const n = read(`c:${c}`);
      if (n === null) return setError(`The budget for ${c} is not an amount.`);
      if (n) budgets[c] = n;
    }
    if (budget === null) return setError('The monthly budget is not an amount.');
    onSettings((m) => ({ ...m, currency: String(form.get('currency')), budget, budgets }));
    setCurrency(null);
    setError('');
    setBudgeting(false);
    toast.show('Budgets saved');
  };

  // --- bank statements
  const preview = useMemo(() => {
    if (!statement) return null;
    try {
      const read = expensesFromCsv(statement.text, main, statement.monthFirst);
      const made = read.found.map((x: NewExpense) => makeExpense(x, settings));
      const fresh = withoutRepeats(made, entries.filter(isExpense));
      return { ...read, fresh, known: made.length - fresh.length };
    } catch (err) {
      return (err as Error).message;
    }
  }, [statement, main, settings, entries]);
  const readFile = async (file: File) => {
    setError('');
    if (file.size > 5_000_000) return setError('That file is too big. Download a shorter statement and try again.');
    setStatement({ text: await file.text() });
  };
  const importAll = (fresh: ExpenseEntry[]) => {
    if (vaultFull(entries, fresh)) return setError('There is no room for that many. Import a shorter statement.');
    onChange((list) => [...list, ...fresh]);
    setStatement(null);
    show(monthOf(fresh.reduce((last, e) => (e.fields.day > last ? e.fields.day : last), '')));
    toast.show(`${fresh.length} added`, { label: 'Undo', run: () => patch(fresh.map((e) => e.id), () => ({ deletedAt: Date.now() })) });
  };

  const track = (r: Repeating) => {
    const entry: RecordEntry = {
      ...(emptyEntry('record') as RecordEntry), kind: 'subscription', title: r.title,
      fields: { service: r.title, price: `${money(r.amount, r.currency)} ${r.cycle === 'Every month' ? 'a month' : r.cycle === 'Every week' ? 'a week' : 'a year'}`, cycle: r.cycle, renews: r.next },
    };
    onChange((list) => [...list, entry]);
    toast.show('Added to Subscriptions');
  };

  const change = report.spent - report.before;
  const left = report.budget - report.spent;
  const tallest = Math.max(...report.days, 1);
  const highest = Math.max(...months.map((m) => m.spent), 1);
  const pointed = hover ?? day;
  const dayAt = (ev: React.PointerEvent) => { const box = ev.currentTarget.getBoundingClientRect(); return Math.max(1, Math.min(report.days.length, Math.ceil(((ev.clientX - box.left) / box.width) * report.days.length))); };
  const last = monthName(shiftMonth(month, -1), { month: 'long' });

  if (editing) {
    return (
      <div className="page__inner">
        <h1>{all.some((e) => e.id === editing.id) ? 'Edit' : 'Add expense'}</h1>
        <ExpenseForm key={editing.id} initial={editing} isNew={!all.some((e) => e.id === editing.id)} settings={settings} accounts={accounts} categories={usedCategories} onSave={save} onCancel={() => setEditing(null)}
          onDelete={() => { trash([editing.id], 'Moved to trash'); setEditing(null); }} />
      </div>
    );
  }

  return (
    <div className="page__inner">
      <DaySwitch page="expenses" onGo={onGo} />
      <header className="calendar__head">
        <h1>Expenses</h1>
        <button className="btn btn--primary" onClick={add}><Plus /> Add</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {full && <p className="notice">Your vault is almost full, so new expenses from assistants are waiting. Export old expenses, delete them here, then empty the trash.</p>}

      {pairs.length > 0 && (
        <section className="panel stack" aria-label="Possible duplicates">
          <h2>Is this the same payment?</h2>
          {pairs.slice(0, 5).map(([a, b]) => (
            <div key={b.id} className="stack stack--tight">
              <span><strong>{money(cents(b), b.fields.currency)}</strong> · {a.title}, {showDay(a.fields.day, { day: 'numeric', month: 'short' })} and {b.title}, {showDay(b.fields.day, { day: 'numeric', month: 'short' })}</span>
              <span className="row-inline">
                <button className="btn" onClick={() => trash([b.id], 'Removed the second one')}>Same, remove one</button>
                <button className="btn" onClick={() => patch([b.id], (e) => { const { twin: _, ...fields } = e.fields; return { fields }; })}>Keep both</button>
              </span>
            </div>
          ))}
          {pairs.length > 5 && <p className="small muted">And {pairs.length - 5} more.</p>}
        </section>
      )}

      <section className="panel stack" aria-label="This month">
        <div className="money__month">
          <button className="icon-btn" aria-label="Previous month" onClick={() => show(shiftMonth(month, -1))}><Back /></button>
          <h2 aria-live="polite">{monthName(month)}</h2>
          <button className="icon-btn calendar__next" aria-label="Next month" disabled={month >= monthOf(today)} onClick={() => show(shiftMonth(month, 1))}><Back /></button>
        </div>
        {currencies.length > 1 && (
          <div className="segments" role="group" aria-label="Currency">{currencies.slice(0, 5).map((c) => <button key={c} className={c === currency ? 'active' : ''} aria-pressed={c === currency} onClick={() => { setCurrency(c); setDay(null); }}>{c}</button>)}</div>
        )}
        <div className="money__total"><strong>{amount(report.spent)}</strong><span className="muted">spent</span></div>
        {report.budget > 0 && (
          <div className="stack stack--tight">
            <Meter value={report.spent} max={report.budget} />
            <span className={left < 0 ? 'danger' : 'muted'}>{left < 0 ? `${amount(-left)} over your ${amount(report.budget)} budget` : `${amount(left)} left of ${amount(report.budget)}${report.daysLeft ? `, about ${amount(Math.floor(left / report.daysLeft / 100) * 100)} a day` : ''}`}</span>
          </div>
        )}
        <dl className="money__facts">
          {report.income > 0 && <div><dt>Income</dt><dd>{amount(report.income)}</dd></div>}
          {report.income > 0 && <div><dt>{report.income >= report.spent ? 'Kept' : 'Short'}</dt><dd>{amount(Math.abs(report.income - report.spent))}</dd></div>}
          {report.before > 0 && <div><dt>Compared to {last}</dt><dd>{change === 0 ? 'The same' : `${amount(Math.abs(change))} ${change > 0 ? 'more' : 'less'}${report.daysLeft ? ' by now' : ''}`}</dd></div>}
          {report.forecast !== null && <div><dt>At this pace</dt><dd>{amount(report.forecast, true)} by month end</dd></div>}
        </dl>
        {report.spent > 0 && (
          <figure className="money__chart">
            <figcaption className="small muted">{pointed ? `${showDay(`${month}-${String(pointed).padStart(2, '0')}`, { weekday: 'short', day: 'numeric', month: 'short' })}: ${amount(report.days[pointed - 1])}` : 'Spending each day. Tap a day to see its payments.'}</figcaption>
            <div className="bars" role="img" aria-label={`Spending each day of ${monthName(month)}. The most was ${amount(tallest)}. Every payment is in the list below.`}
              onPointerMove={(ev) => ev.pointerType === 'mouse' && setHover(dayAt(ev))} onPointerLeave={() => setHover(null)} onClick={(ev) => { const d = dayAt(ev as unknown as React.PointerEvent); setHover(null); setDay(d === day ? null : d); setLimit(PAGE); }}>
              {report.days.map((n, i) => <span key={i} className={pointed && pointed !== i + 1 ? 'dim' : ''}><i style={{ height: `${Math.max(0, n / tallest) * 100}%` }} /></span>)}
            </div>
            <div className="bars__days small muted" aria-hidden="true"><span>1</span><span>{Math.ceil(report.days.length / 2)}</span><span>{report.days.length}</span></div>
          </figure>
        )}
      </section>

      {all.length === 0 && (
        <section className="panel stack">
          <h2>Let Claude fill this in</h2>
          <p>If your assistant can read your email, ask it to add payments from your bank and shop emails. They arrive locked with your key, so only you can read them here.</p>
          <blockquote className="notice">{PROMPT}</blockquote>
          <div className="row-inline">
            <button className="btn btn--primary" onClick={() => navigator.clipboard.writeText(PROMPT).then(() => toast.show('Copied. Paste it to your assistant.'), () => toast.show('Could not copy. Select the text instead.'))}><Copy /> Copy request</button>
            <button className="btn" onClick={onOpenAssistant}>Connect an assistant</button>
          </div>
        </section>
      )}

      {report.categories.length > 0 && (
        <section className="panel stack" aria-label="Categories">
          <div className="health__row"><h2>Categories</h2>{category && <button className="link" onClick={() => setCategory(null)}>Show all</button>}</div>
          <ul className="money__cats">
            {report.categories.map((c) => (
              <li key={c.name}>
                <button aria-pressed={category === c.name} className={category && category !== c.name ? 'dim' : ''} onClick={() => { setCategory(category === c.name ? null : c.name); setLimit(PAGE); }}>
                  <span className="money__line"><span>{c.name}</span><strong>{amount(c.spent)}</strong></span>
                  <Meter value={c.spent} max={c.budget || Math.max(report.spent, c.spent)} plain={!c.budget} />
                  <span className={`small ${c.budget && c.spent > c.budget ? 'danger' : 'muted'}`}>{c.budget ? (c.spent > c.budget ? `${amount(c.spent - c.budget)} over ${amount(c.budget)}` : `${amount(c.budget - c.spent)} left of ${amount(c.budget)}`) : report.spent > 0 ? `${Math.round((c.spent / report.spent) * 100)}% of spending` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {budgeting ? (
        <form className="panel stack" onSubmit={saveBudgets} aria-label="Budgets">
          <h2>Monthly budgets</h2>
          <label className="field"><span>Main currency</span><select name="currency" defaultValue={main}>{[...new Set([main, ...CURRENCIES, ...currencies])].map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="field"><span>Everything together</span><input name="total" inputMode="decimal" autoComplete="off" defaultValue={settings?.budget ? settings.budget / 100 : ''} placeholder="No limit" /></label>
          <div className="grid-2">
            {[...new Set<string>([...CATEGORIES, ...usedCategories])].map((c) => <label key={c} className="field"><span>{c}</span><input name={`c:${c}`} inputMode="decimal" autoComplete="off" defaultValue={settings?.budgets?.[c] ? settings.budgets[c] / 100 : ''} placeholder="No limit" /></label>)}
          </div>
          <div className="row-inline"><button className="btn btn--primary">Save</button><button type="button" className="btn" onClick={() => { setBudgeting(false); setError(''); }}>Cancel</button></div>
        </form>
      ) : <div className="row-inline"><button className="btn" onClick={() => setBudgeting(true)}>{settings?.budget || Object.keys(settings?.budgets ?? {}).length ? 'Change budgets' : 'Set budgets'}</button></div>}

      {all.length > 0 && (
        <section className="panel stack" aria-label="Payments">
          <h2>{words.length ? 'Search results' : day ? showDay(`${month}-${String(day).padStart(2, '0')}`, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Payments'}</h2>
          <div className="search"><Search /><input aria-label="Search payments" placeholder="Search all months" value={query} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }} /></div>
          {accounts.length > 1 && <select aria-label="Account" value={account} onChange={(e) => setAccount(e.target.value)}><option value="">All accounts</option>{accounts.map((a) => <option key={a}>{a}</option>)}</select>}
          {(day || category) && !words.length && <button className="link" onClick={() => { setDay(null); setCategory(null); }}>Show the whole month</button>}
          {[...byDay].map(([d, list]) => (
            <div key={d}>
              <h3 className="money__day">{showDay(d, { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })}</h3>
              <ul className="people">
                {list.map((e) => {
                  const kind = kindOf(e);
                  return (
                    <li key={e.id}>
                      <button className="item" onClick={() => setEditing(e)}>
                        <span className="item__text"><span className="item__title">{e.title}</span><span className="item__sub">{[kind === 'expense' ? categoryOf(e) : EXPENSE_KINDS[kind] ?? '', e.fields.account, e.fields.from && `from ${e.fields.from}`].filter(Boolean).join(' · ')}</span></span>
                        <span className={`money__amount ${kind === 'expense' ? '' : 'muted'}`}>{kind === 'income' || kind === 'refund' ? '+' : ''}{money(cents(e), e.fields.currency)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {shown.length === 0 && <p className="muted">{words.length ? 'No payments match.' : 'No payments here.'}</p>}
          {shown.length > limit && <button className="btn" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
        </section>
      )}

      {months.some((m) => m.spent > 0) && (
        <section className="panel stack" aria-label="Six months">
          <h2>Month by month</h2>
          <div className="months">
            {months.map((m) => (
              <button key={m.month} aria-pressed={m.month === month} aria-label={`${monthName(m.month)}, ${amount(m.spent)}`} onClick={() => show(m.month)}>
                <span className="small">{m.spent ? amount(m.spent, true) : ''}</span><span className="months__bar"><i style={{ height: `${Math.max(0, m.spent / highest) * 100}%` }} /></span><span className="small muted">{monthName(m.month, { month: 'short' })}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {report.shops.length > 1 && (
        <section className="panel" aria-label="Top shops">
          <h2>Where most went</h2>
          {report.shops.slice(0, 5).map((s) => <div key={s.name} className="kv money__line"><span>{s.name} <span className="small muted">{s.times} {s.times === 1 ? 'time' : 'times'}</span></span><strong>{amount(s.spent)}</strong></div>)}
        </section>
      )}

      {repeating.length > 0 && (
        <section className="panel" aria-label="Repeating payments">
          <h2>Payments that repeat</h2>
          {repeating.map((r) => (
            <div key={r.key} className="kv health__row">
              <span><strong>{r.title}</strong> <span className="small muted">{money(r.amount, r.currency)} {r.cycle.toLowerCase()}, next about {showDay(r.next, { day: 'numeric', month: 'short' })}</span></span>
              <button className="btn" aria-label={`Track ${r.title}`} onClick={() => track(r)}>Track</button>
            </div>
          ))}
          <p className="small muted">Track adds it to Subscriptions, so its next date shows on Home and in your calendar.</p>
        </section>
      )}

      <section className="panel stack" aria-label="Import and export">
        <h2>Bank statements</h2>
        <p className="small muted">Download a statement from your bank as a CSV file. It is read on this device only.</p>
        <input ref={fileInput} type="file" accept=".csv,text/csv" hidden aria-label="Bank statement" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ''; }} />
        <div className="row-inline">
          <button className="btn" onClick={() => fileInput.current?.click()}>Import statement</button>
          {all.length > 0 && <button className="btn" onClick={() => { downloadText(`onevault-expenses-${today}.csv`, expensesToCsv(all), 'text/csv'); toast.show('Exported. The file is not encrypted.'); }}>Export all</button>}
        </div>
        {typeof preview === 'string' && <p className="error" role="alert">{preview}</p>}
        {preview && typeof preview !== 'string' && (
          <div className="stack" role="status">
            <p><strong>{preview.fresh.length}</strong> new {preview.fresh.length === 1 ? 'payment' : 'payments'}{preview.known > 0 && `, ${preview.known} already here`}{preview.skipped > 0 && `, ${preview.skipped} other rows left out`}.</p>
            {preview.fresh.slice(0, 3).map((e) => <div key={e.id} className="kv money__line"><span>{showDay(e.fields.day)} · {e.title}</span><strong>{kindOf(e) === 'income' ? '+' : ''}{money(cents(e), e.fields.currency)}</strong></div>)}
            {preview.unsure && <button className="link" onClick={() => setStatement({ ...statement!, monthFirst: !preview.monthFirst })}>Dates look wrong? Read them as {preview.monthFirst ? 'day/month' : 'month/day'}</button>}
            <div className="row-inline">{preview.fresh.length > 0 && <button className="btn btn--primary" onClick={() => importAll(preview.fresh)}>Add {preview.fresh.length}</button>}<button className="btn" onClick={() => setStatement(null)}>Cancel</button></div>
          </div>
        )}
      </section>
    </div>
  );
}
