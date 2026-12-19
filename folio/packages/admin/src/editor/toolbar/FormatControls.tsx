// The text controls of the block toolbar (PLAN 12.8): text alignment for blocks whose `supports` has textAlign,
// and, while a field of the block is being typed in, the marks that field allows (4.2) and the link popover.
// Buttons keep the text selection: a press does not take focus from the text, and the command focuses it again.
import type { MarkType } from '@folio/shared/richtext';
import type { Editor as TiptapEditor } from '@tiptap/react';
import {
  Bold,
  ChevronDown,
  Code,
  Italic,
  Link,
  Strikethrough,
  Subscript,
  Superscript,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignStart,
  Underline,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useReducer, type MouseEvent } from 'react';
import { useT } from '../../app/i18n';
import { IconButton, MenuButton, ToolbarSeparator, type MenuEntry } from '../../ui';
import { openLinkPopover, useLive } from '../rich-text/live';
import { useEditor } from '../store/context';
import { useBlock } from '../store/selectors';

type Align = 'start' | 'center' | 'end';

const ALIGN_ICONS: Record<Align, LucideIcon> = { start: TextAlignStart, center: TextAlignCenter, end: TextAlignEnd };

// i18n-keys: editor.toolbar.align_start editor.toolbar.align_center editor.toolbar.align_end
/** Text alignment of a block whose `supports` has textAlign (4.3). Start is the default and stores nothing. */
export function TextAlignControl({ blockId }: { blockId: string }) {
  const editor = useEditor();
  const t = useT();
  const block = useBlock(blockId);
  const raw = block?.attrs['textAlign'];
  const current: Align = raw === 'center' || raw === 'end' ? raw : 'start';
  const items: MenuEntry[] = (['start', 'center', 'end'] as const).map((align) => ({
    id: align,
    label: t(`editor.toolbar.align_${align}`),
    icon: ALIGN_ICONS[align],
    checked: current === align,
    onSelect: () => editor.actions.updateAttrs(blockId, { textAlign: align === 'start' ? undefined : align }),
  }));
  return <MenuButton label={t('editor.toolbar.align')} icon={ALIGN_ICONS[current]} iconOnly items={items} />;
}

interface MarkButton {
  mark: Exclude<MarkType, 'link'>;
  icon: LucideIcon;
  /** i18n key. */
  label: string;
}

// i18n-keys: editor.toolbar.bold editor.toolbar.italic editor.toolbar.underline editor.toolbar.strike
// i18n-keys: editor.toolbar.code editor.toolbar.subscript editor.toolbar.superscript
const MAIN_MARKS: readonly MarkButton[] = [
  { mark: 'bold', icon: Bold, label: 'editor.toolbar.bold' },
  { mark: 'italic', icon: Italic, label: 'editor.toolbar.italic' },
];

const MORE_MARKS: readonly MarkButton[] = [
  { mark: 'underline', icon: Underline, label: 'editor.toolbar.underline' },
  { mark: 'strike', icon: Strikethrough, label: 'editor.toolbar.strike' },
  { mark: 'code', icon: Code, label: 'editor.toolbar.code' },
  { mark: 'subscript', icon: Subscript, label: 'editor.toolbar.subscript' },
  { mark: 'superscript', icon: Superscript, label: 'editor.toolbar.superscript' },
];

/** Re-renders on every transaction of the live editor, so pressed states follow the caret. */
function useTiptapTick(tt: TiptapEditor | null): void {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (tt === null) return;
    const on = () => tick();
    tt.on('transaction', on);
    return () => {
      tt.off('transaction', on);
    };
  }, [tt]);
}

function hasMark(tt: TiptapEditor, mark: MarkType): boolean {
  return !tt.isDestroyed && tt.schema.marks[mark] !== undefined;
}

/** Keeps focus and the text selection in the field when a button is pressed with the mouse. */
function keepSelection(event: MouseEvent) {
  event.preventDefault();
}

/** Turns a mark on or off over the selection of the live field. */
export function toggleMark(tt: TiptapEditor, mark: MarkType): boolean {
  if (!hasMark(tt, mark)) return false;
  return tt.chain().focus().toggleMark(mark).run();
}

/** The format buttons of the field being typed in, when it belongs to this block. */
export function FormatControls({ blockId }: { blockId: string }) {
  const editor = useEditor();
  const t = useT();
  const tt = useLive((s) => (s.id === blockId && s.tiptap !== null && !s.tiptap.isDestroyed ? s.tiptap : null));
  useTiptapTick(tt);
  if (tt === null) return null;
  const main = MAIN_MARKS.filter((m) => hasMark(tt, m.mark));
  const more = MORE_MARKS.filter((m) => hasMark(tt, m.mark));
  const link = hasMark(tt, 'link');
  if (main.length === 0 && more.length === 0 && !link) return null;
  const moreItems: MenuEntry[] = more.map((m) => ({
    id: m.mark,
    label: t(m.label),
    icon: m.icon,
    checked: tt.isActive(m.mark),
    onSelect: () => toggleMark(tt, m.mark),
  }));
  return (
    <>
      <ToolbarSeparator />
      {main.map((m) => (
        <IconButton
          key={m.mark}
          icon={m.icon}
          label={t(m.label)}
          aria-pressed={tt.isActive(m.mark)}
          onMouseDown={keepSelection}
          onClick={() => toggleMark(tt, m.mark)}
        />
      ))}
      {link ? (
        <IconButton
          icon={Link}
          label={t('editor.toolbar.link')}
          aria-pressed={tt.isActive('link')}
          onMouseDown={keepSelection}
          onClick={() => {
            tt.commands.focus();
            openLinkPopover(editor);
          }}
        />
      ) : null}
      {moreItems.length > 0 ? <MenuButton label={t('editor.toolbar.more_formats')} icon={ChevronDown} iconOnly items={moreItems} /> : null}
    </>
  );
}
