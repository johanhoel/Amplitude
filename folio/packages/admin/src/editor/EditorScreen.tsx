// The editor screen (PLAN 12, 13.1): `/admin/posts/new?type=page&lang=sv` creates an auto-draft and goes on to
// `/admin/edit/:id`, which loads the post with its server autosave, the post type, the theme and the editor
// context, and opens one editor instance with the top bar, the block library or list view, the canvas under the
// title, and the inspector with the document panel. Autosave, the local copy and the restore prompt (12.10), and
// a revision restore handed over by the revisions screen (12.11), are wired here.
import type { Post } from '@folio/shared/hooks';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ApiError, api, isApiError } from '../app/api';
import { useDocumentTitle } from '../app/documentTitle';
import { errorText } from '../app/errors';
import { useT } from '../app/i18n';
import { userCan, useMe, type Me } from '../app/session';
import { clearMediaCache } from '../blocks/media';
import {
  AdminLink,
  Button,
  ConfirmDialog,
  FieldServicesProvider,
  MediaPicker,
  Notice,
  Spinner,
  useAnnounce,
  type FieldServices,
  type MediaPickerProps,
} from '../ui';
import { hasUnsavedChanges } from './autosave/autosave';
import { readLocalCopy, removeLocalCopy } from './autosave/local-copy';
import { pickRestore, type LoadedPost, type RestoreCandidate } from './autosave/restore';
import { RestorePrompt } from './autosave/RestorePrompt';
import { useAutosave } from './autosave/useAutosave';
import { Canvas } from './canvas/Canvas';
import { useDocumentUndoKeys } from './canvas/undo-keys';
import { EditorDnd } from './dnd/EditorDnd';
import { useFileDrop } from './dnd/file-drop';
import { canvasDndSlots } from './dnd/hooks';
import { DocumentPanel } from './document/DocumentPanel';
import { infoFromPost, setDocumentInfo, useDocumentInfo, type PostTypeInfo, type ThemeInfo } from './document/info';
import { postLoad, type EditPost } from './document/post';
import { useDocumentSync } from './document/sync';
import { TITLE_ID, TitleField } from './document/TitleField';
import styles from './EditorScreen.module.css';
import { isRestoreRequest, restoreRevision } from './history/restore';
import { Inspector } from './inspector/Inspector';
import { LibraryPanel } from './inserter/LibraryPanel';
import { QuickInserter } from './inserter/QuickInserter';
import { ListView } from './list-view/ListView';
import { useEditor } from './store/context';
import { DEFAULT_CANVAS_STYLES, EditorProvider, createEditor, type Editor } from './store/editor';
import { useDocState, useUiState } from './store/selectors';
import { BlockToolbar } from './toolbar/BlockToolbar';
import { saveStore } from './toolbar/save';
import { TopBar } from './toolbar/TopBar';

/** What the editor loads before it opens. The post is required; the rest falls back to defaults. */
export interface EditorData {
  post: EditPost;
  postTypes: PostTypeInfo[] | null;
  theme: ThemeInfo | null;
  context: Record<string, unknown> | null;
}

/** The list screen of a post type (13.4). */
export function listPathOf(type: string): string {
  if (type === 'post') return '/posts';
  if (type === 'page') return '/pages';
  return `/types/${encodeURIComponent(type)}`;
}

async function loadEditorData(postId: number, signal: AbortSignal): Promise<EditorData> {
  const optional = <T,>(promise: Promise<T>): Promise<T | null> => promise.catch(() => null);
  const [post, postTypes, theme] = await Promise.all([
    api.get<EditPost>(`/posts/${postId}`, { query: { context: 'edit' }, signal }),
    optional(api.get<PostTypeInfo[]>('/post-types', { signal })),
    optional(api.get<ThemeInfo>('/theme', { signal })),
  ]);
  const context = await optional(api.get<Record<string, unknown>>('/editor/context', { query: { lang: post.lang }, signal }));
  return { post, postTypes, theme, context };
}

function homeUrlOf(context: Record<string, unknown> | null): string {
  const site = context?.['site'];
  if (typeof site !== 'object' || site === null) return '';
  const url = (site as { homeUrl?: unknown }).homeUrl;
  return typeof url === 'string' ? url : '';
}

/** One editor instance for a loaded post, with the document panel's facts and the save state filled in. */
export function createPostEditor(data: EditorData, me: Me | null): Editor {
  const { post, postTypes, theme, context } = data;
  // Media may have changed on the Media screen since the last editor in this session: load it again.
  clearMediaCache();
  const typeInfo = postTypes?.find((p) => p.name === post.type) ?? null;
  const editor: Editor = createEditor({
    load: postLoad(post),
    can: (capability, objectId) => {
      if (objectId === undefined || objectId !== post.id) return userCan(me, capability);
      const s = editor.doc.getState();
      return userCan(me, capability, {
        type: s.postType,
        status: s.fields.status,
        authorId: s.fields.authorId > 0 ? s.fields.authorId : null,
        capabilityType: typeInfo?.capabilityType ?? (s.postType === 'page' ? 'page' : 'post'),
      });
    },
    env: {
      tokens: theme?.tokens ?? {},
      context,
      styles: theme && theme.cssUrls.length > 0 ? theme.cssUrls : DEFAULT_CANVAS_STYLES,
    },
  });
  setDocumentInfo(editor, {
    ...infoFromPost(post),
    postType: typeInfo,
    layouts: theme?.layouts ?? [],
    homeUrl: homeUrlOf(context),
  });
  saveStore(editor).setState({ serverStatus: post.status });
  return editor;
}

function loadedPostOf(post: Post): LoadedPost {
  return { id: post.id, version: post.version, updatedAt: post.updatedAt, title: post.title, excerpt: post.excerpt, doc: post.doc, meta: post.meta };
}

// ------------------------------------------------------------------------------------------------------------
// The editor's layout

function BackLink() {
  const t = useT();
  const postType = useDocState((s) => s.postType);
  const plural = useDocumentInfo((s) => s.postType?.labels.plural ?? '');
  return (
    <AdminLink to={listPathOf(postType)} className={styles.back}>
      <ArrowLeft size={18} aria-hidden="true" focusable="false" />
      <span>{plural !== '' ? t('editor.screen.back_to', { list: plural }) : t('editor.screen.back')}</span>
    </AdminLink>
  );
}

function StartPanel() {
  const inserter = useUiState((s) => s.panels.inserter);
  const listView = useUiState((s) => s.panels.listView);
  if (!inserter && !listView) return null;
  return <div className={styles.start}>{inserter ? <LibraryPanel /> : <ListView />}</div>;
}

const CANVAS_SLOTS = { ...canvasDndSlots, BlockToolbar, QuickInserter };

/** The media picker of the blocks and the inspector's media fields: uploads from it belong to the post. */
function PostMediaPicker(props: MediaPickerProps) {
  const postId = useDocState((s) => s.postId);
  return <MediaPicker {...props} attachTo={postId} />;
}

const FIELD_SERVICES: FieldServices = { MediaPicker: PostMediaPicker };

function CanvasArea() {
  const files = useFileDrop();
  return (
    <div className={styles.canvasArea} data-fo-canvas-scroller="" data-scheme="light">
      <TitleField />
      <Canvas slots={CANVAS_SLOTS} onFilesDragOver={files.onFilesDragOver} onFilesDrop={files.onFilesDrop} />
    </div>
  );
}

/** Asks before an in-app link leaves the editor while changes are not on the server yet. */
function LeaveGuard() {
  const editor = useEditor();
  const t = useT();
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    return currentLocation.pathname !== nextLocation.pathname && hasUnsavedChanges(editor.doc.getState());
  });
  if (blocker.state !== 'blocked') return null;
  return (
    <ConfirmDialog
      open
      title={t('editor.screen.leave_title')}
      confirmLabel={t('editor.screen.leave')}
      onConfirm={() => blocker.proceed()}
      onCancel={() => blocker.reset()}
    >
      <p>{t('editor.screen.leave_text')}</p>
    </ConfirmDialog>
  );
}

function EditorTitle() {
  const t = useT();
  const title = useDocState((s) => s.fields.title.trim());
  const singular = useDocumentInfo((s) => s.postType?.labels.singular ?? '');
  useDocumentTitle(
    title !== ''
      ? t('editor.screen.document_title', { title })
      : singular !== ''
        ? t('editor.screen.document_title_new', { type: singular })
        : null,
  );
  return null;
}

export interface PostEditorProps {
  data: EditorData;
  me: Me | null;
}

/** The editor for one loaded post. */
export function PostEditor({ data, me }: PostEditorProps) {
  const t = useT();
  const announce = useAnnounce();
  const location = useLocation();
  const navigate = useNavigate();
  const [editor] = useState(() => createPostEditor(data, me));
  const userId = me?.id ?? 0;
  const loaded = useMemo(() => loadedPostOf(data.post), [data.post]);
  const [restoreId] = useState(() => (isRestoreRequest(location.state) ? location.state.restoreRevision : null));
  const restored = useRef(false);
  const [candidate, setCandidate] = useState<RestoreCandidate | null>(() => {
    if (restoreId !== null || userId === 0) return null;
    const local = readLocalCopy(data.post.id, userId);
    const picked = pickRestore(loaded, data.post.autosave, local);
    // A copy that holds the same content as the post is of no more use.
    if (local !== null && picked?.source !== 'local') removeLocalCopy(data.post.id, userId);
    return picked;
  });

  useAutosave(editor, { userId });
  useDocumentSync(editor);
  useDocumentUndoKeys(editor);

  // A revision restore handed over by the revisions screen: once, and the route state is cleared so a reload
  // does not restore it again.
  useEffect(() => {
    const id = restoreId;
    if (id === null || restored.current) return;
    restored.current = true;
    void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    restoreRevision(editor, id)
      .then((outcome) => announce(outcome === 'restored' ? t('editor.screen.revision_restored') : t('editor.screen.revision_unsaved'), outcome === 'restored' ? 'polite' : 'assertive'))
      .catch(() => announce(t('editor.screen.revision_failed'), 'assertive'))
      .finally(() => {
        // The Restore button went with the revisions screen; the restored document starts at its title.
        const active = document.activeElement;
        if (active === null || active === document.body) document.getElementById(TITLE_ID)?.focus();
      });
    // Runs once for the editor; the location it read is the one the editor opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, restoreId]);

  return (
    <EditorProvider editor={editor}>
      <FieldServicesProvider value={FIELD_SERVICES}>
        <EditorTitle />
        <EditorDnd>
          <div className={styles.editor} data-fo-editor="">
            <TopBar start={<BackLink />} className={styles.top} />
            <div className={styles.body}>
              <StartPanel />
              <CanvasArea />
              <Inspector documentTab={<DocumentPanel />} className={styles.end} />
            </div>
          </div>
        </EditorDnd>
        <LeaveGuard />
        {candidate !== null ? (
          <RestorePrompt
            candidate={candidate}
            post={loaded}
            userId={userId}
            hasServerAutosave={data.post.autosave !== null}
            onDone={() => setCandidate(null)}
          />
        ) : null}
      </FieldServicesProvider>
    </EditorProvider>
  );
}

// ------------------------------------------------------------------------------------------------------------
// Loading and creating

type LoadState = { status: 'error'; error: unknown } | { status: 'ready'; data: EditorData };

function LoadError({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const t = useT();
  const notFound = isApiError(error) && error.status === 404;
  const forbidden = isApiError(error) && error.status === 403;
  return (
    <div className={styles.message}>
      <h1>{t('shell.screen.editor')}</h1>
      <Notice level="error">{notFound ? t('editor.screen.not_found') : forbidden ? t('editor.screen.forbidden') : errorText(error, t)}</Notice>
      <p className={styles.actions}>
        {!notFound && !forbidden ? <Button onClick={onRetry}>{t('editor.screen.retry')}</Button> : null}
        <AdminLink to="/">{t('editor.screen.dashboard')}</AdminLink>
      </p>
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className={styles.message} aria-busy="true">
      <p className={styles.loading}>
        <Spinner label={label} /> <span>{label}</span>
      </p>
    </div>
  );
}

function PostEditorLoader({ postId }: { postId: number }) {
  const t = useT();
  const me = useMe();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; state: LoadState } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    loadEditorData(postId, controller.signal)
      .then((data) => setResult({ attempt, state: { status: 'ready', data } }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ attempt, state: { status: 'error', error } });
      });
    return () => controller.abort();
  }, [postId, attempt]);

  if (result === null || result.attempt !== attempt) return <Loading label={t('editor.screen.loading')} />;
  if (result.state.status === 'error') return <LoadError error={result.state.error} onRetry={() => setAttempt((n) => n + 1)} />;
  return <PostEditor data={result.state.data} me={me} />;
}

/** Posts being created, by the history entry that asked: StrictMode runs effects twice, and one is enough. */
const creating = new Map<string, Promise<Post>>();

function NewPost({ type, lang }: { type: string; lang: string | null }) {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    const key = `${location.key}:${attempt}`;
    let pending = creating.get(key);
    if (pending === undefined) {
      pending = api.post<Post>('/posts', { type, ...(lang !== null && lang !== '' ? { lang } : {}) });
      creating.set(key, pending);
    }
    pending
      .then((post) => {
        creating.delete(key);
        if (alive) void navigate(`/edit/${post.id}`, { replace: true });
      })
      .catch((e: unknown) => {
        creating.delete(key);
        if (alive) setError(e);
      });
    return () => {
      alive = false;
    };
  }, [location.key, attempt, type, lang, navigate]);

  if (error !== null) {
    return (
      <LoadError
        error={error}
        onRetry={() => {
          setError(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <Loading label={t('editor.screen.creating')} />;
}

export function EditorScreen() {
  const params = useParams();
  const [search] = useSearchParams();
  const raw = params['id'];
  if (raw === undefined) {
    const type = search.get('type') ?? 'post';
    return <NewPost type={/^[a-z][a-z0-9_]{0,19}$/.test(type) ? type : 'post'} lang={search.get('lang')} />;
  }
  const postId = Number(raw);
  if (!/^[1-9]\d{0,15}$/.test(raw) || !Number.isSafeInteger(postId)) {
    return <LoadError error={new ApiError(404, 'not_found', '')} onRetry={() => undefined} />;
  }
  return <PostEditorLoader key={postId} postId={postId} />;
}
