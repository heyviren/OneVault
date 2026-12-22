import { useCallback, useEffect, useState } from 'react';
import type { AssistantItem } from './assistant';
import type { Cloud } from './cloud';

/** The shared list, refreshed when the app is reopened and every minute, since assistants change it too. */
export function useAssistantItems(cloud: Cloud) {
  const [items, setItems] = useState<AssistantItem[] | null>(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      setItems(await cloud.listAssistantItems());
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }, [cloud]);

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

  return { items, error, reload };
}
