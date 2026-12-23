import { useState, type FormEvent } from 'react';
import { CATEGORIES, EXPENSE_KINDS, type ExpenseKind } from '../lib/expenseData';
import { chooseCategory, CURRENCIES, kindOf, merchantKey, parseAmount, type ExpenseEntry } from '../lib/expenses';
import type { MoneySettings } from '../lib/types';

interface Props {
  initial: ExpenseEntry;
  isNew: boolean;
  settings: MoneySettings | undefined;
  accounts: string[];
  categories: string[];
  /** `rest` is set when part of the payment was split off into its own expense. */
  onSave: (e: ExpenseEntry, options: { always: boolean; rest?: { amount: number; category: string } }) => void;
  onDelete: () => void;
  onCancel: () => void;
}

const OWN = '+';

export function ExpenseForm({ initial, isNew, settings, accounts, categories, onSave, onDelete, onCancel }: Props) {
  const f = initial.fields;
  const [amount, setAmount] = useState(f.amount ?? '');
  const [currency, setCurrency] = useState(f.currency);
  const [kind, setKind] = useState<ExpenseKind>(kindOf(initial));
  const [title, setTitle] = useState(initial.title);
  const [day, setDay] = useState(f.day);
  const [category, setCategory] = useState(f.category ?? '');
  const [own, setOwn] = useState('');
  const [account, setAccount] = useState(f.account ?? '');
  const [notes, setNotes] = useState(initial.notes);
  const [always, setAlways] = useState(false);
  const [split, setSplit] = useState<{ amount: string; category: string } | null>(null);
  const [error, setError] = useState('');

  const guess = chooseCategory(title, undefined, settings);
  const options = [...new Set([...CATEGORIES, ...categories, ...(category && category !== OWN ? [category] : [])])];
  const counts = kind === 'expense' || kind === 'refund';
  const chosen = category === OWN ? own.trim() : category || guess;

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    const total = parseAmount(amount);
    if (!total || total < 0) return setError('Enter an amount, like 450 or 1,250.50.');
    if (counts && !chosen) return setError('Enter a name for the new category.');
    let rest: { amount: number; category: string } | undefined;
    if (split) {
      const part = parseAmount(split.amount);
      if (!part || part < 0 || part >= total) return setError('The part you split off must be smaller than the whole amount.');
      rest = { amount: part, category: split.category };
    }
    const fields: Record<string, string> = { ...f, amount: String(rest ? Math.round((total - rest.amount) * 100) / 100 : total), currency, day, category: chosen, account: account.trim() };
    if (kind === 'expense') delete fields.kind;
    else fields.kind = kind;
    if (!fields.account) delete fields.account;
    onSave({ ...initial, title: title.trim() || EXPENSE_KINDS[kind], notes: notes.trim(), fields }, { always: always && counts, rest });
  };

  return (
    <form className="panel stack" onSubmit={submit} aria-label={isNew ? 'New expense' : 'Edit expense'}>
      <div className="segments" role="group" aria-label="Kind">
        {(Object.keys(EXPENSE_KINDS) as ExpenseKind[]).map((k) => <button key={k} type="button" className={kind === k ? 'active' : ''} aria-pressed={kind === k} onClick={() => { setKind(k); setSplit(null); }}>{k === 'transfer' ? 'Transfer' : EXPENSE_KINDS[k]}</button>)}
      </div>
      {kind === 'transfer' && <p className="small muted">Money moved between your own accounts, or a card bill you paid. It isn't counted as spending.</p>}
      <div className="grid-2">
        <label className="field"><span>Amount</span><input inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={isNew} required /></label>
        <label className="field"><span>Currency</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>{[...new Set([currency, ...CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</select>
        </label>
      </div>
      <label className="field"><span>{kind === 'income' ? 'From' : 'Paid to'}</span><input value={title} maxLength={120} autoComplete="off" onChange={(e) => setTitle(e.target.value)} placeholder={kind === 'income' ? 'e.g. Salary' : 'e.g. Swiggy'} /></label>
      <label className="field"><span>Date</span><input type="date" value={day} onChange={(e) => setDay(e.target.value)} required /></label>
      {counts && (
        <>
          <label className="field"><span>Category</span>
            <select value={category || guess} onChange={(e) => setCategory(e.target.value)}>{options.map((c) => <option key={c}>{c}</option>)}<option value={OWN}>New category…</option></select>
          </label>
          {category === OWN && <label className="field"><span>Name of the new category</span><input value={own} maxLength={40} autoFocus onChange={(e) => setOwn(e.target.value)} /></label>}
          {chosen && chosen !== guess && merchantKey(title) && <label className="check"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> <span>Always use {chosen} for {title.trim()}</span></label>}
        </>
      )}
      <label className="field"><span>{kind === 'income' ? 'Paid into' : 'Paid with'}</span><input value={account} maxLength={40} list="expense-accounts" autoComplete="off" onChange={(e) => setAccount(e.target.value)} placeholder="e.g. HDFC card 1234 or Cash" /></label>
      <datalist id="expense-accounts">{accounts.map((a) => <option key={a} value={a} />)}</datalist>
      <label className="field"><span>Notes</span><textarea rows={2} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
      {counts && (split ? (
        <div className="grid-2" role="group" aria-label="Split">
          <label className="field"><span>Move this much</span><input inputMode="decimal" value={split.amount} autoFocus onChange={(e) => setSplit({ ...split, amount: e.target.value })} /></label>
          <label className="field"><span>to category</span><select value={split.category} onChange={(e) => setSplit({ ...split, category: e.target.value })}>{options.map((c) => <option key={c}>{c}</option>)}</select></label>
        </div>
      ) : <button type="button" className="link" onClick={() => setSplit({ amount: '', category: 'Other' })}>Split between two categories</button>)}
      {f.from && <p className="small muted">Added by {f.from}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row-inline">
        <button className="btn btn--primary">Save</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        {!isNew && <button type="button" className="btn btn--ghost danger" onClick={onDelete}>Delete</button>}
      </div>
    </form>
  );
}
