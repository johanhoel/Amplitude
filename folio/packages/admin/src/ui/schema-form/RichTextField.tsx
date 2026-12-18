// The richtext field (PLAN 9.5, 4.2): one small TipTap editor with the marks the field allows. The value is the
// stored rich text (Inline or Paragraphs); fromProseMirror drops anything the field does not allow.
import { fromProseMirror, MARK_TYPES, toProseMirror, type MarkType, type RichTextValue } from '@folio/shared/richtext';
import { checkUrl } from '@folio/shared/util';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { EditorContent, Node, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { Bold, Code, Italic, Link, Strikethrough, Subscript as SubIcon, Superscript as SupIcon, Underline, Unlink } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { Button } from '../Button';
import fieldStyles from '../Field.module.css';
import { IconButton, type IconComponentProps } from '../IconButton';
import { Popover } from '../Popover';
import { TextInput } from '../TextInput';
import { Toolbar } from '../Toolbar';
import { useFormContext } from './context';
import styles from './SchemaForm.module.css';

/** A document that holds exactly one paragraph: the 'inline' kind. */
const InlineDocument = Node.create({ name: 'doc', topNode: true, content: 'paragraph' });
/** A document of paragraphs: the 'paragraphs' kind. */
const ParagraphsDocument = Node.create({ name: 'doc', topNode: true, content: 'paragraph+' });
/** A token (PLAN 4.2) kept as one atom, so a stored {name} survives an edit of the text around it. */
const TokenNode = Node.create({
  name: 'token',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ name: { default: '' }, args: { default: null } }),
  parseHTML: () => [{ tag: 'span[data-fo-token]' }],
  renderHTML: ({ node }) => ['span', { 'data-fo-token': String(node.attrs['name']), class: styles.token }, `{${String(node.attrs['name'])}}`],
});

const MARK_BUTTONS: { mark: Exclude<MarkType, 'link'>; icon: ComponentType<IconComponentProps>; key: string }[] = [
  { mark: 'bold', icon: Bold, key: 'shell.richtext.bold' },
  { mark: 'italic', icon: Italic, key: 'shell.richtext.italic' },
  { mark: 'underline', icon: Underline, key: 'shell.richtext.underline' },
  { mark: 'strike', icon: Strikethrough, key: 'shell.richtext.strike' },
  { mark: 'code', icon: Code, key: 'shell.richtext.code' },
  { mark: 'subscript', icon: SubIcon, key: 'shell.richtext.subscript' },
  { mark: 'superscript', icon: SupIcon, key: 'shell.richtext.superscript' },
];

export interface RichTextFieldProps {
  id: string;
  label: ReactNode;
  help: string | undefined;
  error: string | null;
  required: boolean;
  kind: 'inline' | 'paragraphs';
  marks: readonly MarkType[] | undefined;
  value: RichTextValue;
  disabled: boolean;
  onChange(value: RichTextValue): void;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function RichTextField({ id, label, help, error, required, kind, marks, value, disabled, onChange }: RichTextFieldProps) {
  const ctx = useFormContext();
  const allowed: readonly MarkType[] = marks ?? MARK_TYPES;
  const labelId = `${id}-label`;
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helpId].filter(Boolean).join(' ');
  const last = useRef<RichTextValue>(value);
  // The latest onChange, for TipTap's update callback (the editor is not rebuilt when it changes).
  const change = useRef(onChange);
  useLayoutEffect(() => {
    change.current = onChange;
  });

  const attributes: Record<string, string> = {
    id,
    role: 'textbox',
    'aria-multiline': kind === 'paragraphs' ? 'true' : 'false',
    'aria-labelledby': labelId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(error ? { 'aria-invalid': 'true' } : {}),
    ...(required ? { 'aria-required': 'true' } : {}),
    class: [fieldStyles.input, styles.richtext].join(' '),
  };
  const attributesKey = JSON.stringify(attributes);

  const editor = useEditor(
    {
      editable: !disabled,
      extensions: [
        kind === 'inline' ? InlineDocument : ParagraphsDocument,
        TokenNode,
        StarterKit.configure({
          document: false,
          heading: false,
          codeBlock: false,
          blockquote: false,
          horizontalRule: false,
          bulletList: false,
          orderedList: false,
          listItem: false,
          listKeymap: false,
          dropcursor: false,
          gapcursor: false,
          trailingNode: false,
          bold: allowed.includes('bold') ? {} : false,
          italic: allowed.includes('italic') ? {} : false,
          underline: allowed.includes('underline') ? {} : false,
          strike: allowed.includes('strike') ? {} : false,
          code: allowed.includes('code') ? {} : false,
          link: allowed.includes('link')
            ? { openOnClick: false, autolink: false, protocols: ['tel', 'folio'], isAllowedUri: (url) => checkUrl(url) !== null }
            : false,
        }),
        ...(allowed.includes('subscript') ? [Subscript] : []),
        ...(allowed.includes('superscript') ? [Superscript] : []),
      ],
      content: toProseMirror(value, kind),
      editorProps: { attributes },
      onUpdate: ({ editor: e }) => {
        const next = fromProseMirror(e.getJSON(), kind, allowed);
        last.current = next;
        change.current(next);
      },
    },
    // Rebuilt only when the schema changes; an error or help text that comes or goes updates the attributes below.
    [kind, allowed.join(',')],
  );

  useEffect(() => {
    editor?.setOptions({ editorProps: { attributes: JSON.parse(attributesKey) as Record<string, string> } });
  }, [editor, attributesKey]);

  // A value set from outside (a reset, an Assist result) replaces the editor's content.
  useEffect(() => {
    if (!editor || sameJson(value, last.current)) return;
    last.current = value;
    editor.commands.setContent(toProseMirror(value, kind), { emitUpdate: false });
  }, [editor, value, kind]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  return (
    <div className={fieldStyles.field}>
      <span className={fieldStyles.label} id={labelId}>
        {label}
        {required ? (
          <>
            {' '}
            <span className={fieldStyles.required}>
              <span aria-hidden="true">*</span>
              <span className="fo-visually-hidden">{ctx.adminT('shell.field.required')}</span>
            </span>
          </>
        ) : null}
      </span>
      {editor && !disabled ? <MarkToolbar editor={editor} allowed={allowed} /> : null}
      <EditorContent editor={editor} />
      {error ? (
        <p className={fieldStyles.error} id={errorId}>
          {error}
        </p>
      ) : null}
      {help ? (
        <p className={fieldStyles.help} id={helpId}>
          {help}
        </p>
      ) : null}
    </div>
  );
}

function MarkToolbar({ editor, allowed }: { editor: Editor; allowed: readonly MarkType[] }) {
  const ctx = useFormContext();
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => Object.fromEntries([...MARK_TYPES].map((mark) => [mark, e.isActive(mark)])) as Record<MarkType, boolean>,
  });
  const linkRef = useRef<HTMLButtonElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState('');
  const linkInvalid = href !== '' && checkUrl(href) === null;

  return (
    <Toolbar label={ctx.adminT('shell.richtext.toolbar')} className={styles.richToolbar}>
      {MARK_BUTTONS.filter((b) => allowed.includes(b.mark)).map((b) => (
        <IconButton
          key={b.mark}
          icon={b.icon}
          iconSize={16}
          label={ctx.adminT(b.key)}
          aria-pressed={active[b.mark]}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editor.chain().focus().toggleMark(b.mark).run()}
        />
      ))}
      {allowed.includes('link') ? (
        <>
          <IconButton
            ref={linkRef}
            icon={Link}
            iconSize={16}
            label={ctx.adminT('shell.richtext.link')}
            aria-pressed={active.link}
            aria-expanded={linkOpen}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setHref(String(editor.getAttributes('link')['href'] ?? ''));
              setLinkOpen(true);
            }}
          />
          {active.link ? (
            <IconButton
              icon={Unlink}
              iconSize={16}
              label={ctx.adminT('shell.richtext.unlink')}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()}
            />
          ) : null}
          <Popover open={linkOpen} onClose={() => setLinkOpen(false)} anchor={linkRef} label={ctx.adminT('shell.richtext.link')}>
            <form
              className={styles.linkForm}
              onSubmit={(event) => {
                // The popover is portalled, but React still bubbles the submit to the form around the field.
                event.preventDefault();
                event.stopPropagation();
                if (linkInvalid) return;
                const chain = editor.chain().focus().extendMarkRange('link');
                if (href.trim() === '') chain.unsetLink().run();
                else chain.setLink({ href: checkUrl(href)?.url ?? href }).run();
                setLinkOpen(false);
              }}
            >
              <label className={fieldStyles.label} htmlFor={`${editor.instanceId}-href`}>
                {ctx.adminT('shell.richtext.link_url')}
              </label>
              <TextInput
                id={`${editor.instanceId}-href`}
                type="text"
                inputMode="url"
                value={href}
                invalid={linkInvalid}
                onChange={(event) => setHref(event.target.value)}
              />
              <Button type="submit" size="small" variant="primary" disabled={linkInvalid}>
                {ctx.adminT('shell.richtext.link_apply')}
              </Button>
            </form>
          </Popover>
        </>
      ) : null}
    </Toolbar>
  );
}
