// Declarative admin (PLAN 9.8): resources, actions, pages, widgets, notices and palette commands (13.17). Every
// title, label, message and confirm text is a key in the plugin's domain, or literal text after '='.
import type { FieldSchema } from '@folio/shared/fields';
import type { User } from '@folio/shared/hooks';
import type { IconKey } from '@folio/shared/icons';

export type ColumnFormat = 'text' | 'datetime' | 'email' | 'url' | 'badge' | 'number' | 'bytes' | 'boolean';

export interface ResourceColumn {
  field: string;
  format?: ColumnFormat;
  sortable?: boolean;
}

export interface ResourceDef<T> {
  /** /^[a-z][a-z0-9-]{0,31}$/ */
  name: string;
  label: { singular: string; plural: string };
  /**
   * table: a p_<id>_ table with `id INTEGER PRIMARY KEY`, one column per field named as the field key in snake_case
   * (postTypes -> post_types; JSON text for structured values), created_at, updated_at (ms); fields of type static
   * and hidden need no column. collection: api.storage.collection records.
   */
  storage: { table: string } | { collection: string };
  fields: Record<string, FieldSchema>;
  /** `createdAt` and `updatedAt` may be named as columns, sort fields and date-range filters without declaring them. */
  list: {
    columns: (string | ResourceColumn)[];
    search?: string[];
    filters?: { field: string; kind: 'select' | 'boolean' | 'date-range' }[];
    defaultSort?: { field: string; dir: 'asc' | 'desc' };
    perPage?: number;
    emptyText?: string;
  };
  form?: { sections?: { title: string; fields: string[] }[] };
  capability: { read: string; write: string };
  /** Default true. */
  create?: boolean;
  edit?: boolean;
  delete?: boolean;
  /** Writes need a recent confirm-password (14.3). */
  confirmPassword?: boolean;
  csv?: { export?: boolean; import?: boolean };
  actions?: ActionDef[];
  /** The count next to the menu item. */
  badge?(): number;
  hooks?: {
    beforeSave?(row: T, c: { isNew: boolean; user: User; previous: T | null }): T | Promise<T>;
    afterSave?(row: T, c: { isNew: boolean; user: User }): void | Promise<void>;
    /** Throw HttpError(409, 'in_use') to refuse. */
    beforeDelete?(row: T, c: { user: User }): void | Promise<void>;
    afterDelete?(row: T): void | Promise<void>;
    /** Fills computed values (static fields) before a row goes to the list or form. */
    decorate?(row: T, c: { user: User; lang: string }): T;
  };
}

/** A stored resource row: the fields plus the columns core adds. */
export type ResourceRow<T> = T & { id: number; createdAt: number; updatedAt: number };

/** What `api.resources.define` returns: read access to the resource's rows from plugin code. */
export interface ResourceHandle<T> {
  readonly name: string;
  get(id: number): ResourceRow<T> | null;
  count(): number;
}

export type ActionScope = 'row' | 'bulk' | 'toolbar' | 'form';

export interface ActionRunInput {
  /** At most 500 for bulk calls. */
  ids: (number | string)[];
  values: Record<string, unknown>;
  user: User;
  /** The admin language of the user. */
  lang: string;
}

export interface ActionDef {
  id: string;
  label: string;
  scope: ActionScope;
  capability?: string;
  confirm?: string;
  danger?: boolean;
  /** The admin asks for the password first (14.3). */
  confirmPassword?: boolean;
  /** Asked for in a dialog first. */
  fields?: Record<string, FieldSchema>;
  run(i: ActionRunInput): Promise<ActionResult>;
}

export type ActionResult = {
  /** A key, or literal text after '='. */
  message?: string;
  vars?: Record<string, string | number>;
  level?: 'success' | 'info' | 'warning' | 'error';
  reload?: boolean;
  navigate?: string;
  /** The admin shows JobProgress until the job ends, then reloads the view. */
  jobId?: number;
  download?: { filename: string; contentType: string; body: string | Buffer } | { url: string };
};

export type AdminMenuParent =
  | 'top'
  | 'content'
  | 'media'
  | 'comments'
  | 'appearance'
  | 'plugins'
  | 'users'
  | 'tools'
  | 'settings'
  | 'profile';

export type AdminPageView =
  | { kind: 'resource'; resource: string }
  /** The manifest settings form. */
  | { kind: 'settings'; actions?: ActionDef[] }
  /** source: a plugin API route; GET returns values, PUT saves them. `save: false` hides the Save button. */
  | { kind: 'form'; fields: Record<string, FieldSchema>; source: string; actions?: ActionDef[]; save?: boolean }
  | { kind: 'dashboard'; widgets: WidgetDef[]; actions?: ActionDef[] }
  | { kind: 'tabs'; tabs: { id: string; title: string; view: AdminPageView }[] }
  /** 'admin/<file>.js', the escape hatch; no bundled plugin uses it. */
  | { kind: 'module'; module: string };

export interface AdminPage {
  /** URL /admin/ext/<plugin>/<id>. */
  id: string;
  title: string;
  menu: { parent: AdminMenuParent; position?: number; icon?: IconKey };
  capability: string;
  badge?: { resource: string };
  view: AdminPageView;
}

export type WidgetFormat = 'text' | 'number' | 'bytes' | 'datetime' | 'percent';

export interface WidgetDef {
  id: string;
  title: string;
  capability?: string;
  kind: 'number' | 'chart' | 'table' | 'list' | 'text';
  /** A plugin API route returning WidgetData. */
  source: string;
  span?: 1 | 2 | 3;
  refreshS?: number;
  chart?: { type: 'line' | 'bar'; x: string; series: { key: string; label: string }[] };
  /** Kind 'table': which row keys to show, in order. */
  columns?: { key: string; label: string; format?: WidgetFormat }[];
  link?: { label: string; page: string };
}

export type WidgetData =
  | { value: number; label?: string; delta?: number; format?: 'number' | 'bytes' | 'percent' }
  /** Chart and table. */
  | { rows: Record<string, string | number>[] }
  | { items: { title: string; url?: string; meta?: string }[] }
  | { text: string };

/** `api.admin.addNotice`. `text` and `link.label` are keys. */
export interface NoticeDef {
  id: string;
  level: 'info' | 'warning' | 'error';
  text: string;
  vars?: Record<string, string | number>;
  capability?: string;
  dismissible?: boolean;
  link?: { label: string; href: string };
}

/** The argument of `api.admin.registerCommand` (13.17). Ids are '<plugin>.<name>'; label and keywords are keys. */
export interface CommandDef {
  id: string;
  label: string;
  keywords?: string[];
  icon?: IconKey;
  capability: string;
  /** An admin path, or */
  href?: string;
  /** a declarative ActionDef id of this plugin (9.8). */
  action?: string;
}

/** The action a palette command runs, resolved at request time from the plugin's pages and resources (3.5). */
export interface CommandActionInfo {
  id: string;
  /** `/api/v1/ext/<plugin>/pages/<page>/actions/<id>` or `/api/v1/ext/<plugin>/res/<resource>/actions/<id>`. */
  path: string;
  label: string;
  confirm?: string;
  danger?: boolean;
  confirmPassword?: boolean;
  fields?: Record<string, FieldSchema>;
}

/** A row of `GET /api/v1/admin/commands` (7.4, 3.5), labels translated. */
export type CommandInfo = Omit<CommandDef, 'capability' | 'action'> & { owner: string; action?: CommandActionInfo };
