import { recordKind } from '../lib/records';
import type { Entry, EntryType } from '../lib/types';
import { Wallet, Bank, Card, Grid, Key, Note, Person, Users } from './Icons';

export const TYPE_META: Record<EntryType, { label: string; plural: string; Icon: typeof Key }> = {
  login: { label: 'Login', plural: 'Logins', Icon: Key },
  card: { label: 'Card', plural: 'Cards', Icon: Card },
  note: { label: 'Note', plural: 'Notes', Icon: Note },
  identity: { label: 'Identity', plural: 'Identities', Icon: Person },
  bank: { label: 'Bank account', plural: 'Bank accounts', Icon: Bank },
  record: { label: 'Item', plural: 'More', Icon: Grid },
};

/** The name of an item's type. Never fails, so an item from a newer version of the app can't break this one. */
export const typeLabel = (e: Entry) => (e.type === 'record' ? recordKind(e).label : (TYPE_META[e.type]?.label ?? 'Item'));
export const typeIcon = (e: Entry) => (e.type === 'record' && e.kind === 'person' ? Users : e.type === 'record' && e.kind === 'expense' ? Wallet : TYPE_META[e.type]?.Icon ?? Grid);
