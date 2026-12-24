import { mergeDropKeys } from './assistant';
import type { Entry, VaultData } from './types';

/**
 * Merge two copies of a vault edited on different devices.
 * Per entry, the most recently updated version wins; a deletion wins over any edit made before it.
 * The most recently changed settings win; ties go to `local` (the device the user is looking at).
 */
export function mergeVaults(local: VaultData, remote: VaultData): VaultData {
  const deleted: Record<string, number> = { ...remote.deleted };
  for (const [id, t] of Object.entries(local.deleted)) deleted[id] = Math.max(t, deleted[id] ?? 0);

  const byId = new Map<string, Entry>();
  for (const e of [...remote.entries, ...local.entries]) {
    const prev = byId.get(e.id);
    if (!prev || e.updatedAt >= prev.updatedAt) byId.set(e.id, e);
  }
  const entries = [...byId.values()].filter((e) => !(deleted[e.id] >= e.updatedAt));

  // Drop tombstones older than 90 days to keep the vault small.
  const cutoff = Date.now() - 90 * 86_400_000;
  for (const id of Object.keys(deleted)) if (deleted[id] < cutoff) delete deleted[id];

  const newest = (remote.settings.updatedAt ?? 0) > (local.settings.updatedAt ?? 0) ? remote.settings : local.settings;
  const { widgets, widgetsAt } = (remote.settings.widgetsAt ?? 0) > (local.settings.widgetsAt ?? 0) ? remote.settings : local.settings;
  const { money, moneyAt } = (remote.settings.moneyAt ?? 0) > (local.settings.moneyAt ?? 0) ? remote.settings : local.settings;
  const setup = { ...remote.settings.setup, ...local.settings.setup };
  const recovery = [local.settings.recovery, remote.settings.recovery].reduce((a, b) => ((b?.changedAt ?? 0) > (a?.changedAt ?? 0) ? b : a));
  const ai = [local.settings.ai, remote.settings.ai].reduce((a, b) => ((b?.changedAt ?? 0) > (a?.changedAt ?? 0) ? b : a));
  const settings = { ...newest, ...(ai && { ai }), ...(recovery && { recovery }), ...(Object.keys(setup).length > 0 && { setup }), ...(widgetsAt && { widgets, widgetsAt }), ...(moneyAt && { money, moneyAt }) };
  const dropKeys = mergeDropKeys(local.dropKeys, remote.dropKeys);
  const emergency = [...new Map([...(remote.emergency ?? []), ...(local.emergency ?? [])].map((k) => [k.id, k])).values()];
  return { entries, settings, deleted, ...(dropKeys.length > 0 && { dropKeys }), ...(emergency.length > 0 && { emergency }) };
}
