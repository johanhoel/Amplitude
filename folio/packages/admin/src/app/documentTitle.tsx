import { createContext, useContext, useEffect, type ReactNode } from 'react';

type SetTitle = (title: string | null) => void;

const TitleContext = createContext<SetTitle>(() => undefined);

/** Lets the screens inside override the title the shell takes from the route's handle. */
export function DocumentTitleProvider({ setTitle, children }: { setTitle: SetTitle; children: ReactNode }) {
  return <TitleContext value={setTitle}>{children}</TitleContext>;
}

/**
 * Sets the screen part of document.title ("Pages ‹ Site title", 13.1) while the calling screen is shown, for
 * titles that depend on data (a post type's label, a plugin page's title). `title` is translated text.
 */
export function useDocumentTitle(title: string | null): void {
  const setTitle = useContext(TitleContext);
  useEffect(() => {
    setTitle(title);
    return () => setTitle(null);
  }, [title, setTitle]);
}
