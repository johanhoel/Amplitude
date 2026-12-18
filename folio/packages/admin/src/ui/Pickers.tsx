// PostPicker, TermPicker and UserPicker (PLAN 13.1): a search field with suggestions and the chosen items as chips.
// SchemaForm uses them for the post, term and user field types (9.5).
import type { Term } from '@folio/shared/hooks';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useState } from 'react';
import { api, isApiError } from '../app/api';
import { useT } from '../app/i18n';
import { Combobox, type ComboboxOption } from './Combobox';
import { IconButton } from './IconButton';
import styles from './Pickers.module.css';

interface PickerBase {
  id?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-describedby'?: string;
}

interface ChosenItem {
  value: string;
  label: string;
}

/** The chosen items, each with a Remove button (24x24, 13.11). */
function ChosenList({ items, onRemove, disabled }: { items: readonly ChosenItem[]; onRemove(value: string): void; disabled?: boolean }) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <ul className={styles.chosen}>
      {items.map((item) => (
        <li key={item.value} className={styles.chosenItem}>
          <span>{item.label}</span>
          <IconButton
            icon={X}
            iconSize={14}
            label={t('shell.picker.remove', { item: item.label })}
            disabled={disabled}
            onClick={() => onRemove(item.value)}
          />
        </li>
      ))}
    </ul>
  );
}

function asList<T>(value: T | readonly T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? [...(value as readonly T[])] : [value as T];
}

/** Labels picked in this session, so a new chip shows its name before any lookup. */
function usePicked() {
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const remember = (option: ComboboxOption) => setPicked((map) => new Map(map).set(option.value, option.label));
  return { picked, remember };
}

// Posts ------------------------------------------------------------------------------------------------------

interface SearchHit {
  id: number;
  type: string;
  title: string;
  lang: string;
  translationGroup: string;
}

interface PostRow {
  id: number;
  title: string;
  translationGroup: string;
}

export interface PostPickerProps extends PickerBase {
  /** Translation groups (4.6): one, or a list with `multiple`. */
  value: string | readonly string[] | null;
  onChange(value: string | string[] | null): void;
  multiple?: boolean;
  /** Post types to search; default every type the user can edit. */
  postTypes?: readonly string[];
  /** The content language to search in. */
  lang?: string;
}

/** Picks posts or pages by translation group, through GET /api/v1/search (7.4). */
export function PostPicker({ value, onChange, multiple = false, postTypes, lang, ...rest }: PostPickerProps) {
  const t = useT();
  const groups = asList(value);
  const { picked, remember } = usePicked();
  const unknown = groups.filter((group) => !picked.has(group));
  const labels = useQuery({
    queryKey: ['picker', 'posts', unknown],
    enabled: unknown.length > 0,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const found = new Map<string, string>();
      await Promise.all(
        unknown.map(async (group) => {
          const list = await api.get<{ items: PostRow[] }>('/posts', { query: { translationGroup: group, perPage: 1 }, signal });
          const row = list.items[0];
          if (row) found.set(group, row.title);
        }),
      );
      return found;
    },
  });
  const items = groups.map((group) => ({
    value: group,
    label: picked.get(group) ?? labels.data?.get(group) ?? t('shell.picker.unknown_post'),
  }));
  const set = (next: string[]) => onChange(multiple ? next : (next[0] ?? null));

  return (
    <div className={styles.picker}>
      <ChosenList items={items} disabled={rest.disabled} onRemove={(group) => set(groups.filter((g) => g !== group))} />
      {/* Always shown, so focus stays here after a pick; in single mode a pick replaces the value. */}
      <Combobox
        {...rest}
        minChars={1}
        placeholder={t('shell.picker.search_posts')}
        loadOptions={async (q, signal) => {
          const hits = await api.get<SearchHit[]>('/search', {
            query: { q, lang, type: postTypes && postTypes.length > 0 ? postTypes : undefined },
            signal,
          });
          return hits
            .filter((hit) => !groups.includes(hit.translationGroup))
            .map((hit) => ({ value: hit.translationGroup, label: hit.title || t('shell.picker.untitled'), description: hit.type }));
        }}
        onSelect={(option) => {
          remember(option);
          set(multiple ? [...groups, option.value] : [option.value]);
        }}
      />
    </div>
  );
}

// Terms ------------------------------------------------------------------------------------------------------

export interface TermPickerProps extends PickerBase {
  taxonomy: string;
  /** Term ids. */
  value: number | readonly number[] | null;
  onChange(value: number | number[] | null): void;
  multiple?: boolean;
  lang?: string;
}

/** Picks terms of one taxonomy through GET /api/v1/terms (7.4). */
export function TermPicker({ taxonomy, value, onChange, multiple = false, lang, ...rest }: TermPickerProps) {
  const t = useT();
  const ids = asList(value);
  const { picked, remember } = usePicked();
  const all = useQuery({
    queryKey: ['picker', 'terms', taxonomy, lang],
    enabled: ids.some((id) => !picked.has(String(id))),
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      api.get<{ items: Term[] }>('/terms', { query: { taxonomy, lang, perPage: 100 }, signal }),
  });
  const items = ids.map((id) => ({
    value: String(id),
    label: picked.get(String(id)) ?? all.data?.items.find((term) => term.id === id)?.name ?? t('shell.picker.unknown_term', { id }),
  }));
  const set = (next: number[]) => onChange(multiple ? next : (next[0] ?? null));

  return (
    <div className={styles.picker}>
      <ChosenList items={items} disabled={rest.disabled} onRemove={(v) => set(ids.filter((id) => String(id) !== v))} />
      <Combobox
        {...rest}
        placeholder={t('shell.picker.search_terms')}
        loadOptions={async (search, signal) => {
          const list = await api.get<{ items: Term[] }>('/terms', {
            query: { taxonomy, search: search || undefined, lang, perPage: 20 },
            signal,
          });
          return list.items
            .filter((term) => !ids.includes(term.id))
            .map((term) => ({ value: String(term.id), label: term.name }));
        }}
        onSelect={(option) => {
          remember(option);
          set(multiple ? [...ids, Number(option.value)] : [Number(option.value)]);
        }}
      />
    </div>
  );
}

// Users ------------------------------------------------------------------------------------------------------

interface UserRow {
  id: number;
  displayName: string;
  login?: string;
  role?: string;
}

export interface UserPickerProps extends PickerBase {
  value: number | null;
  onChange(value: number | null): void;
  /** Only users with these roles. */
  roles?: readonly string[];
}

/**
 * Picks one user through GET /api/v1/users (7.4). A user without list_users searches the authors list
 * (`?who=authors`, edit_posts) instead.
 */
export function UserPicker({ value, onChange, roles, ...rest }: UserPickerProps) {
  const t = useT();
  const { picked, remember } = usePicked();
  const label = useQuery({
    queryKey: ['picker', 'user', value],
    enabled: value !== null && !picked.has(String(value)),
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const list = await api.get<{ items: UserRow[] }>('/users', { query: { who: 'authors', perPage: 100 }, signal });
      return list.items.find((user) => user.id === value)?.displayName ?? null;
    },
  });
  const items =
    value === null
      ? []
      : [{ value: String(value), label: picked.get(String(value)) ?? label.data ?? t('shell.picker.unknown_user', { id: value }) }];

  const searchUsers = async (search: string, signal: AbortSignal): Promise<UserRow[]> => {
    const role = roles?.length === 1 ? roles[0] : undefined;
    try {
      const list = await api.get<{ items: UserRow[] }>('/users', { query: { search: search || undefined, role, perPage: 20 }, signal });
      return list.items;
    } catch (error) {
      if (!isApiError(error) || error.status !== 403) throw error;
      const list = await api.get<{ items: UserRow[] }>('/users', { query: { who: 'authors', search: search || undefined, perPage: 20 }, signal });
      return list.items;
    }
  };

  return (
    <div className={styles.picker}>
      <ChosenList items={items} disabled={rest.disabled} onRemove={() => onChange(null)} />
      <Combobox
        {...rest}
        placeholder={t('shell.picker.search_users')}
        loadOptions={async (search, signal) => {
          const users = await searchUsers(search, signal);
          return users
            .filter((user) => !roles || roles.length === 0 || user.role === undefined || roles.includes(user.role))
            .map((user) => ({ value: String(user.id), label: user.displayName, description: user.login }));
        }}
        onSelect={(option) => {
          remember(option);
          onChange(Number(option.value));
        }}
      />
    </div>
  );
}
