import { useCallback, useEffect, useState } from 'react';
import type { AssistantItem, AssistantLink } from './assistant';
import type { Cloud } from './cloud';

export type SharedList = ReturnType<typeof useAssistantItems>;

/** The shared list, refreshed when the app is reopened and every minute, since assistants change it too. */
export function useAssistantItems(cloud: Cloud) {
  const [items, setItems] = useState<AssistantItem[] | null>(null);
  const [links, setLinks] = useState<AssistantLink[]>([]);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const [list, connected] = await Promise.all([cloud.listAssistantItems(), cloud.listAssistantLinks()]);
      setItems(list);
      setLinks(connected);
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [cloud]);

  /** Make a change, then show the server's version. Resolves to whether it worked. */
  const change = useCallback(
    async (work: () => Promise<unknown>): Promise<boolean> => {
      let problem = '';
      try {
        await work();
      } catch (err) {
        problem = (err as Error).message;
      }
      await reload();
      if (problem) setError(problem);
      return !problem;
    },
    [reload],
  );

  useEffect(() => {
    reload();
    const onVisible = () => document.visibilityState === 'visible' && reload();
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(reload, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
    };
  }, [reload]);

  return { cloud, items, links, error, reload, change };
}
