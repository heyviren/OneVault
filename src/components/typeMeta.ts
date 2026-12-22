import type { EntryType } from '../lib/types';
import { Bank, Card, Key, Note, Person } from './Icons';

export const TYPE_META: Record<EntryType, { label: string; plural: string; Icon: typeof Key }> = {
  login: { label: 'Login', plural: 'Logins', Icon: Key },
  card: { label: 'Card', plural: 'Cards', Icon: Card },
  note: { label: 'Note', plural: 'Notes', Icon: Note },
  identity: { label: 'Identity', plural: 'Identities', Icon: Person },
  bank: { label: 'Bank account', plural: 'Bank accounts', Icon: Bank },
};
