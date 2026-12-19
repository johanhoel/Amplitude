// core/file (PLAN 4.5, 12.4): a link to a library file and an optional download button. The link text is a rich
// text field; while it is empty the site shows the file name, and so does the canvas until the text is edited.
import type { FileAttrs } from '@folio/shared/blocks';
import { File as FileIcon, Replace } from 'lucide-react';
import { useEditor } from '../editor/store/context';
import { useEditingAttr } from '../editor/store/selectors';
import styles from './Blocks.module.css';
import { cx, defineModule, useAttrs, useRootProps } from './common';
import { MediaPlaceholder, MediaState, ReplaceMediaButton, useMedia } from './media';

/** The name render() shows for a file without link text: the last part of its URL. */
export function fileNameOf(url: string): string {
  const path = url.split(/[?#]/)[0] ?? '';
  const last = path.split('/').filter(Boolean).pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

export const fileEdit = defineModule<FileAttrs>({
  type: 'core/file',
  needsPlaceholder: (block) => (block.attrs.mediaId ?? null) === null,
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    return (
      <MediaPlaceholder
        blockId={p.block.id}
        tag="div"
        root={root}
        icon={FileIcon}
        label="blocks.file.title"
        help="blocks.file.placeholder_help"
        kinds={['document', 'image', 'video', 'audio']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs({ mediaId: first.id });
        }}
      />
    );
  },
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    const editor = useEditor();
    const entry = useMedia(a.mediaId);
    const editingLabel = useEditingAttr(p.block.id) === 'label';
    const { RichText } = p;
    if (entry?.status !== 'ready') {
      return (
        <div {...root}>
          <MediaState entry={entry} />
        </div>
      );
    }
    return (
      <div {...root}>
        {a.label.length > 0 || editingLabel ? (
          <RichText attr="label" tag="a" className="fo-file-link" />
        ) : (
          // The file name stands in for the empty link text; a click starts editing the text, as on any field.
          <a className={cx('fo-file-link', styles.fileName)} onClick={() => editor.ui.getState().startTextEditing(p.block.id, 'label', 'end')}>
            {fileNameOf(entry.media.url)}
          </a>
        )}
        {a.showButton ? (
          <>
            {' '}
            <a className="fo-file-button">{p.ctx.t('blocks.file.download')}</a>
          </>
        ) : null}
      </div>
    );
  },
  Toolbar(p) {
    return (
      <ReplaceMediaButton
        label={p.ctx.t('blocks.file.replace')}
        icon={Replace}
        kinds={['document', 'image', 'video', 'audio']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs({ mediaId: first.id });
        }}
      />
    );
  },
});
