import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import styles from './Panel.module.css';

type HeadingLevel = 2 | 3 | 4;

function Heading({ level, className, children }: { level: HeadingLevel; className?: string | undefined; children: ReactNode }) {
  if (level === 2) return <h2 className={className}>{children}</h2>;
  if (level === 4) return <h4 className={className}>{children}</h4>;
  return <h3 className={className}>{children}</h3>;
}

export interface PanelProps {
  /** A header line above the bodies. */
  title?: ReactNode;
  headingLevel?: HeadingLevel;
  className?: string;
  children: ReactNode;
}

/** A box of PanelBody sections (the editor's inspector, a settings sidebar). */
export function Panel({ title, headingLevel = 2, className, children }: PanelProps) {
  return (
    <div className={[styles.panel, className].filter(Boolean).join(' ')}>
      {title ? (
        <Heading level={headingLevel} className={styles.panelTitle}>
          {title}
        </Heading>
      ) : null}
      {children}
    </div>
  );
}

export interface PanelBodyProps {
  title: ReactNode;
  /** Open at first (uncontrolled). Default true. */
  initialOpen?: boolean;
  /** Controlled open state. */
  opened?: boolean;
  onToggle?(open: boolean): void;
  headingLevel?: HeadingLevel;
  className?: string;
  children: ReactNode;
}

/**
 * A collapsible section: the title is a button inside a heading, with aria-expanded, so screen reader users can
 * move by headings and open a section from there.
 */
export function PanelBody({ title, initialOpen = true, opened, onToggle, headingLevel = 3, className, children }: PanelBodyProps) {
  const id = `fo-panel-${useId()}`;
  const [own, setOwn] = useState(initialOpen);
  const open = opened ?? own;
  return (
    <section className={[styles.body, className].filter(Boolean).join(' ')}>
      <Heading level={headingLevel} className={styles.bodyTitle}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => {
            if (opened === undefined) setOwn(!open);
            onToggle?.(!open);
          }}
        >
          <span>{title}</span>
          <ChevronDown className={open ? styles.chevronOpen : styles.chevron} size={18} aria-hidden="true" focusable="false" />
        </button>
      </Heading>
      <div id={id} className={styles.content} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
