// Editor features whose API routes arrive in a later phase (PLAN 18): until then the server answers them with
// 501 not_implemented (7.2), and a request bound to fail still shows in the browser console as a failed request.
// GET /api/v1/editor/context says which of them the server serves (`features`, 7.4); a feature it does not name is
// off, and the editor makes no request for it. A 501 that comes all the same turns the feature off for the rest
// of the page's life, without an error.
import { useStore } from 'zustand';
import { isApiError } from '../app/api';
import { useEditor } from './store/context';
import type { Editor } from './store/editor';

/** tokens: GET /tokens (P3). blockRender: POST /blocks/render (P3). users: GET /users, the author picker (P2). */
export type EditorFeature = 'tokens' | 'blockRender' | 'users';

const refused = new Set<EditorFeature>();

function served(context: Record<string, unknown> | null, feature: EditorFeature): boolean {
  if (refused.has(feature)) return false;
  const features = context?.['features'];
  return typeof features === 'object' && features !== null && (features as Record<string, unknown>)[feature] === true;
}

/** True when the server serves the feature's route. */
export function hasFeature(editor: Pick<Editor, 'env'>, feature: EditorFeature): boolean {
  return served(editor.env.getState().context, feature);
}

/** hasFeature for a component, updated when the editor context changes. */
export function useFeature(feature: EditorFeature): boolean {
  return useStore(useEditor().env, (s) => served(s.context, feature));
}

/** True, and the feature off from now on, when the error says the server does not serve its route yet. */
export function refusedAsNotImplemented(feature: EditorFeature, error: unknown): boolean {
  if (!isApiError(error) || (error.status !== 501 && error.code !== 'not_implemented')) return false;
  refused.add(feature);
  return true;
}

/** Forgets the features a 501 turned off (tests). */
export function resetRefusedFeatures(): void {
  refused.clear();
}
