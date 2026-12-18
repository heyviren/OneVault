import type { EntryType } from '../lib/types';
import { Card, Key, Note } from './Icons';

export const TYPE_META: Record<EntryType, { label: string; plural: string; Icon: typeof Key }> = {
  login: { label: 'Login', plural: 'Logins', Icon: Key },
  card: { label: 'Card', plural: 'Cards', Icon: Card },
  note: { label: 'Secure note', plural: 'Secure notes', Icon: Note },
};
