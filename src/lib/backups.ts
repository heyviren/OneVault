import type { Entry, VaultData } from './types';

/** Items in the backup that are missing from the vault, or in its trash. */
export const missingFrom = (data: VaultData, backup: VaultData): Entry[] => {
  const here = new Set(data.entries.filter((e) => !e.deletedAt).map((e) => e.id));
  return backup.entries.filter((e) => !e.deletedAt && !here.has(e.id));
};

/** Items that are in both but have changed since. */
export const changedSince = (data: VaultData, backup: VaultData): Entry[] => {
  const here = new Map(data.entries.map((e) => [e.id, e]));
  return backup.entries.filter((e) => {
    const now = here.get(e.id);
    return !e.deletedAt && now && !now.deletedAt && now.updatedAt !== e.updatedAt;
  });
};

/**
 * Bring items back from a backup. Nothing is lost by this: items added since stay, and when changed items
 * go back too, their current version is put in the trash.
 */
export function restoreBackup(data: VaultData, backup: VaultData, everything: boolean, now = Date.now()): VaultData {
  const changed = everything ? changedSince(data, backup) : [];
  // Stamped now, so they win over the deletion or edit when devices merge.
  const back = new Map([...missingFrom(data, backup), ...changed].map((e) => [e.id, { ...e, updatedAt: now }]));
  if (back.size === 0) return data;
  const replaced = new Set(changed.map((e) => e.id));
  const kept = data.entries.filter((e) => !back.has(e.id));
  const old = data.entries
    .filter((e) => replaced.has(e.id))
    .map((e) => ({ ...e, id: crypto.randomUUID(), title: `${e.title} (before restoring a backup)`, favorite: false, deletedAt: now, updatedAt: now }));
  const deleted = Object.fromEntries(Object.entries(data.deleted).filter(([id]) => !back.has(id)));
  return { ...data, entries: [...kept, ...back.values(), ...old], deleted };
}
