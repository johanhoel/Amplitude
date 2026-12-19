// What the pointer carries during a drag (PLAN 12.7): the block's icon and title, and a count badge for several
// blocks. DragOverlay shows it; the dragged blocks themselves stay in place at 40% opacity.
import { Box, type LucideIcon } from 'lucide-react';
import { useT } from '../../app/i18n';
import { iconFor } from '../../ui/icons';
import styles from './Dnd.module.css';

export interface DragChipProps {
  /** IconKey of the block type (4.4); an unknown key shows a plain box. */
  icon: string | undefined;
  /** Translated title: "Heading", or the pattern's or media item's name. */
  title: string;
  /** How many blocks are dragged. */
  count: number;
}

function ChipIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon size={16} aria-hidden="true" focusable="false" />;
}

export function DragChip({ icon, title, count }: DragChipProps) {
  const t = useT();
  return (
    <div className={styles.chip} data-drag-chip="">
      <ChipIcon icon={iconFor(icon) ?? Box} />
      <span className={styles.chipTitle}>{title}</span>
      {count > 1 ? (
        <span className={styles.chipCount} aria-label={t('editor.dnd.blocks', { count })}>
          {count}
        </span>
      ) : null}
    </div>
  );
}
