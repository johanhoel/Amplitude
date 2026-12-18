import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export type Politeness = 'polite' | 'assertive';

/** Says `message` to screen reader users. 'assertive' is for errors; everything else is 'polite' (13.11). */
export type Announce = (message: string, politeness?: Politeness) => void;

interface Messages {
  polite: string;
  assertive: string;
}

const AnnounceContext = createContext<Announce>(() => undefined);
const MessagesContext = createContext<Messages>({ polite: '', assertive: '' });

/** The delay between clearing a region and writing the new text, so the same text twice is read twice. */
const REWRITE_MS = 50;

/**
 * Holds the text of the shell's two live regions. Toasts, job progress, "Suggestion ready" and the drag and drop
 * announcements go to the polite one; errors to the assertive one (PLAN 13.11).
 */
export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<Messages>({ polite: '', assertive: '' });
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const announce = useCallback<Announce>((message, politeness = 'polite') => {
    setMessages((current) => ({ ...current, [politeness]: '' }));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setMessages((current) => ({ ...current, [politeness]: message }));
    }, REWRITE_MS);
    timers.current.add(timer);
  }, []);

  return (
    <AnnounceContext value={announce}>
      <MessagesContext value={messages}>{children}</MessagesContext>
    </AnnounceContext>
  );
}

/** The announce() of the shell's live regions. */
export function useAnnounce(): Announce {
  return useContext(AnnounceContext);
}

/** The text in both regions now. */
export function useLiveMessages(): Messages {
  return useContext(MessagesContext);
}

/**
 * The shell's two live regions: one polite (role status) and one assertive (role alert). Rendered once, by the
 * shell and the login screen; both stay in the page while empty, so screen readers know them before text comes.
 */
export function LiveRegion() {
  const { polite, assertive } = useLiveMessages();
  return (
    <>
      <div className="fo-visually-hidden" role="status" aria-live="polite" aria-atomic="true" data-live="polite">
        {polite}
      </div>
      <div className="fo-visually-hidden" role="alert" aria-live="assertive" aria-atomic="true" data-live="assertive">
        {assertive}
      </div>
    </>
  );
}
