import { useCallback, useEffect, useRef, useState } from 'react';
import { isReducedMotion } from '../utils/motion';

export type CoverState = 'closed' | 'opening' | 'open' | 'closing';

interface UseNotebookCoverOptions {
  shareToken: string | null;
  hasUnsavedChanges: boolean;
  onBeforeClose: () => void;
}

export function useNotebookCover({
  shareToken,
  hasUnsavedChanges,
  onBeforeClose,
}: UseNotebookCoverOptions) {
  const [coverState, setCoverState] = useState<CoverState>(() => {
    if (shareToken !== null) return 'open';
    if (typeof window === 'undefined') return 'open';
    if (window.sessionStorage.getItem('subaybayad_book_opened') === '1') return 'open';
    return 'closed';
  });
  const [pendingCloseConfirm, setPendingCloseConfirm] = useState(false);
  const coverTimerRef = useRef<number | null>(null);
  const pushedHistoryRef = useRef(false);

  const handleOpenCover = useCallback(() => {
    if (coverState !== 'closed') return;
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem('subaybayad_book_opened', '1');
        if (!pushedHistoryRef.current) {
          window.history.pushState({ subaybayadBookOpen: true }, '');
          pushedHistoryRef.current = true;
        }
      }
    } catch {
      // Ignore storage/history errors
    }

    if (isReducedMotion()) {
      setCoverState('open');
      return;
    }

    setCoverState('opening');
    if (coverTimerRef.current !== null) {
      window.clearTimeout(coverTimerRef.current);
    }
    coverTimerRef.current = window.setTimeout(() => {
      setCoverState('open');
      coverTimerRef.current = null;
    }, 1150);
  }, [coverState]);

  const executeCloseBook = useCallback(() => {
    setPendingCloseConfirm(false);
    onBeforeClose();

    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem('subaybayad_book_opened');
      }
    } catch {
      // Ignore storage errors
    }

    if (isReducedMotion()) {
      setCoverState('closed');
      return;
    }

    setCoverState('closing');
    if (coverTimerRef.current !== null) {
      window.clearTimeout(coverTimerRef.current);
    }
    coverTimerRef.current = window.setTimeout(() => {
      setCoverState('closed');
      coverTimerRef.current = null;
    }, 1150);
  }, [onBeforeClose]);

  const requestCloseBook = useCallback(() => {
    if (coverState !== 'open') return;
    if (hasUnsavedChanges) {
      setPendingCloseConfirm(true);
      return;
    }
    executeCloseBook();
  }, [coverState, hasUnsavedChanges, executeCloseBook]);

  useEffect(() => {
    const onPopState = () => {
      if (!pushedHistoryRef.current) return;
      pushedHistoryRef.current = false;
      if (coverState === 'open') {
        requestCloseBook();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [coverState, requestCloseBook]);

  useEffect(() => {
    return () => {
      if (coverTimerRef.current !== null) {
        window.clearTimeout(coverTimerRef.current);
      }
    };
  }, []);

  const finishCoverTransition = useCallback(() => {
    if (coverTimerRef.current !== null) {
      window.clearTimeout(coverTimerRef.current);
      coverTimerRef.current = null;
    }
    setCoverState((curr) => {
      if (curr === 'opening') return 'open';
      if (curr === 'closing') return 'closed';
      return curr;
    });
  }, []);

  return {
    coverState,
    setCoverState,
    pendingCloseConfirm,
    setPendingCloseConfirm,
    handleOpenCover,
    executeCloseBook,
    requestCloseBook,
    finishCoverTransition,
  };
}
