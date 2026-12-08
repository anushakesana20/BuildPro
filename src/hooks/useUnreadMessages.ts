import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { unreadMessageCount } from '@/lib/messaging';

/**
 * Number of unread messages for the signed-in user. Refreshed on mount, when the tab becomes visible again and every 60 seconds.
 * This is polling, not real-time push. Failures (e.g. the messaging migration is not installed) count as zero and never break the page.
 */
export function useUnreadMessages(signedIn: boolean): { count: number; refresh: () => void } {
  const [count, setCount] = useState(0);
  const refresh = useCallback(() => {
    if (!signedIn) { setCount(0); return; }
    unreadMessageCount(supabase).then(setCount).catch(() => setCount(0));
  }, [signedIn]);
  useEffect(() => {
    refresh();
    if (!signedIn) return;
    const t = window.setInterval(refresh, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh, signedIn]);
  return { count, refresh };
}
