import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Back that never leaves the app on a dead page. If there is an earlier screen
 * inside the app it goes there; if the page was opened directly (link, reload,
 * new tab) it goes to the fallback instead.
 */
export function useSafeBack(fallback = '/home'): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
    } else {
      navigate(fallback, { replace: true });
    }
  }, [navigate, fallback]);
}
