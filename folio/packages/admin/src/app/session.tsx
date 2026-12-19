// The current user, the session and can() (PLAN 6, 7.1, 7.3, 7.4). GET /api/v1/session gives the user and the
// CSRF token, which stays in memory (api.ts). The server always enforces capabilities; the admin uses can() only
// to hide what a user cannot do.
import { can as canWith, type Role } from '@folio/shared/caps';
import type { FieldSchema } from '@folio/shared/fields';
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery, type QueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api, setCsrfToken } from './api';
import type { ScreenHandle } from './routes';

export type ColorScheme = 'system' | 'light' | 'dark';

/** The signed-in user (7.3). */
export interface Me {
  id: number;
  login: string;
  email: string;
  displayName: string;
  role: Role;
  locale: string;
  caps: string[];
  avatarUrl: string | null;
  /** user_meta admin_color_scheme (13.17). */
  colorScheme: ColorScheme;
}

/** GET /api/v1/session (7.4). */
export interface SessionInfo {
  user: Me | null;
  csrf: string | null;
  adminLanguage: string;
}

/** One way to answer a login challenge (9.11); labels are already in the user's language. */
export interface ChallengeKind {
  id: string;
  label: string;
  fields: Record<string, FieldSchema>;
}

/** POST /api/v1/auth/login (7.4). */
export type LoginResult = { user: Me } | { challenge: { id: string; kinds: ChallengeKind[] } };

export interface LoginInput {
  /** A login or an email address. */
  login: string;
  password: string;
  remember: boolean;
}

export interface ChallengeInput {
  challengeId: string;
  kind: string;
  values: Record<string, unknown>;
}

export const SESSION_KEY = ['session'] as const;

/** Reads the session and keeps its CSRF token for the calls that follow. */
export async function fetchSession(): Promise<SessionInfo> {
  const session = await api.get<SessionInfo>('/session');
  setCsrfToken(session.csrf);
  return session;
}

export const sessionQuery = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: fetchSession,
  staleTime: 60_000,
  retry: false,
});

/** The session. Only for components under the boot gate (AdminApp), which loads it before the first render. */
export function useSession(): SessionInfo {
  return useSuspenseQuery(sessionQuery).data;
}

export function useMe(): Me | null {
  return useSession().user;
}

/** True when the user has the capability (a meta capability needs its object, 6.3). */
export function userCan(me: Me | null, capability: string, object?: unknown): boolean {
  if (me === null) return false;
  return canWith({ id: me.id, role: me.role, caps: me.caps }, capability, object);
}

/** True when the user may open a screen with this `handle.capability`: null is public, a list needs any one. */
export function canOpen(me: Me | null, capability: ScreenHandle['capability']): boolean {
  if (capability === null) return true;
  if (typeof capability === 'string') return userCan(me, capability);
  return capability.some((cap) => userCan(me, cap));
}

/** can(capability, object?) for the signed-in user. */
export function useCan(): (capability: string, object?: unknown) => boolean {
  const me = useMe();
  return useCallback((capability: string, object?: unknown) => userCan(me, capability, object), [me]);
}

/**
 * Drops everything cached for the old user and sets the session to signed out at once, then reads it again: a
 * visitor's admin language comes from Accept-Language, not from the user who just left.
 */
export function clearSession(queryClient: QueryClient, adminLanguage: string): void {
  setCsrfToken(null);
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' && query.queryKey[0] !== 'i18n' });
  queryClient.setQueryData<SessionInfo>(SESSION_KEY, { user: null, csrf: null, adminLanguage });
  void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
}

/**
 * POST /api/v1/auth/login. On `{user}` the session is read again (the session id and CSRF token are new after a
 * login, 14.3); a `{challenge}` is returned to the login screen.
 */
export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: LoginInput) => api.post<LoginResult>('/auth/login', input),
    onSuccess: async (result) => {
      if ('user' in result) await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    },
  });
}

/** POST /api/v1/auth/challenge, the second step of a login with a challenge (9.11). */
export function useLoginChallenge() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ChallengeInput) => api.post<{ user: Me }>('/auth/challenge', input),
    onSuccess: async () => {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    },
  });
}

/**
 * POST /api/v1/auth/logout. The caller clears the session afterwards with clearSession, after it has noted why
 * the user is leaving: the shell redirects to the login screen as soon as the session has no user.
 */
export function useLogout() {
  return useMutation({ mutationFn: () => api.post<void>('/auth/logout') });
}
