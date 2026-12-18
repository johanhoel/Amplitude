// One control per FieldSchema type (PLAN 9.5), and FieldList, which lays out a set of fields with their showIf rules.
import { fieldEntries, isFieldShown, labelText, type FieldSchema, type FieldsInput } from '@folio/shared/fields';
import type { Inline, Paragraphs, RichTextValue } from '@folio/shared/richtext';
import { textOf } from '@folio/shared/richtext';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useRef, type ReactNode, type RefObject } from 'react';
import { api } from '../../app/api';
import { useI18n } from '../../app/i18n';
import { sessionQuery, userCan } from '../../app/session';
import { CheckboxGroup, RadioGroup, type ChoiceOption } from '../ChoiceGroup';
import { ColorPicker, type PaletteColor } from '../ColorPicker';
import { useControlAttrs } from '../control';
import { Field, FieldSet } from '../Field';
import fieldStyles from '../Field.module.css';
import { IconButton } from '../IconButton';
import { IconPicker } from '../IconPicker';
import { NumberInput } from '../NumberInput';
import { PostPicker, TermPicker, UserPicker } from '../Pickers';
import { Select } from '../Select';
import { TextArea } from '../TextArea';
import { TextInput } from '../TextInput';
import { Toggle } from '../Toggle';
import { useFormContext } from './context';
import { fromZonedInput, toZonedInput } from './datetime';
import { GridField } from './GridField';
import { MediaField } from './MediaField';
import { fixedOptions, useRemoteOptions, type RemoteSource } from './options';
import { RepeaterField } from './RepeaterField';
import { RichTextField } from './RichTextField';
import { useFieldServices } from './services';
import styles from './SchemaForm.module.css';
import { schemaFieldId } from './validate';

type Values = Readonly<Record<string, unknown>>;

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

const WIDTH_CLASS = { full: styles.full, half: styles.half, third: styles.third } as const;

export interface FieldListProps {
  fields: FieldsInput;
  values: Values;
  onChange(values: Record<string, unknown>): void;
  /** '' at the top; 'items.0' inside a repeater item. */
  pathPrefix: string;
  /** Repeater levels above (9.5: at most two). */
  depth: number;
  /** Only these keys, in this order (a section). */
  only?: readonly string[];
}

/** A grid of fields; a field whose showIf does not hold is left out. */
export function FieldList({ fields, values, onChange, pathPrefix, depth, only }: FieldListProps) {
  const entries = fieldEntries(fields);
  const shown = only
    ? only.flatMap((name) => entries.filter(([key]) => key === name))
    : entries;
  return (
    <div className={styles.grid}>
      {shown.map(([name, field]) => {
        if (field.type === 'hidden' || !isFieldShown(field, values)) return null;
        const path = pathPrefix ? `${pathPrefix}.${name}` : name;
        return (
          <div key={name} className={[styles.cell, WIDTH_CLASS[field.width ?? 'full']].join(' ')}>
            <SchemaField
              name={name}
              path={path}
              field={field}
              value={values[name]}
              depth={depth}
              loadValue={values[name]}
              onChange={(next) => onChange({ ...values, [name]: next })}
            />
          </div>
        );
      })}
    </div>
  );
}

export interface SchemaFieldProps {
  name: string;
  path: string;
  field: FieldSchema;
  value: unknown;
  onChange(value: unknown): void;
  depth: number;
  /** The value a static field shows when the load data has none. */
  loadValue?: unknown;
}

/** The label of a field, with the content language when the value is per language (9.5 `translatable`). */
function FieldLabel({ field }: { field: FieldSchema }) {
  const ctx = useFormContext();
  return (
    <>
      {labelText(field.label, ctx.t)}
      {field.translatable && ctx.lang ? (
        <>
          {/* The space sits outside the chip: accessible names trim the text of each element. */}{' '}
          <span className={styles.lang}>
            <span aria-hidden="true">{ctx.lang.toUpperCase()}</span>
            <span className="fo-visually-hidden">{ctx.adminT('shell.form.translatable', { lang: ctx.lang })}</span>
          </span>
        </>
      ) : null}
    </>
  );
}

function Assist({ field, path, text, setText }: { field: FieldSchema; path: string; text: string; setText(value: string): void }) {
  const ctx = useFormContext();
  if (!field.assist || !ctx.renderAssist) return null;
  return <div className={styles.assist}>{ctx.renderAssist({ key: path, value: text, setValue: setText })}</div>;
}

/** Rich text from plain text, for an Assist result (one text node per paragraph). */
function richFromText(text: string, kind: 'inline' | 'paragraphs'): Inline | Paragraphs {
  const inline = (line: string): Inline => (line === '' ? [] : [{ type: 'text', text: line }]);
  if (kind === 'inline') return inline(text.replace(/\n+/g, ' '));
  return text.split(/\n{2,}/).map((p) => ({ type: 'paragraph' as const, content: inline(p.replace(/\n/g, ' ')) }));
}

export function SchemaField({ name, path, field, value, onChange, depth, loadValue }: SchemaFieldProps) {
  const ctx = useFormContext();
  const id = schemaFieldId(path, ctx.idPrefix);
  const help = field.help ? labelText(field.help, ctx.t) : undefined;
  const error = ctx.errors[path] ?? null;
  const disabled = ctx.disabled;
  const readOnly = field.readOnly ?? false;
  const label = <FieldLabel field={field} />;
  const required = field.required ?? false;
  const inField = (control: ReactNode, extra?: ReactNode) => (
    <Field id={id} label={label} help={help} error={error} required={required}>
      {control}
      {extra}
    </Field>
  );

  switch (field.type) {
    case 'text':
      return inField(
        <TextInput
          value={asString(value)}
          onChange={(event) => onChange(event.target.value)}
          placeholder={field.placeholder ? labelText(field.placeholder, ctx.t) : undefined}
          maxLength={field.maxLength}
          spellCheck={field.format ? false : undefined}
          autoCapitalize={field.format ? 'off' : undefined}
          className={field.format === 'regex' || field.format === 'ip-or-cidr' ? fieldStyles.mono : undefined}
          readOnly={readOnly}
          disabled={disabled}
        />,
        <Assist field={field} path={path} text={asString(value)} setText={onChange} />,
      );
    case 'textarea': {
      const lines = field.lines === true;
      const text = lines ? asStrings(value).join('\n') : asString(value);
      return inField(
        <TextArea
          rows={field.rows ?? (lines ? 6 : 4)}
          value={text}
          maxLength={lines ? undefined : field.maxLength}
          mono={lines}
          readOnly={readOnly}
          disabled={disabled}
          onChange={(event) => onChange(lines ? event.target.value.split('\n') : event.target.value)}
        />,
        <Assist field={field} path={path} text={text} setText={(next) => onChange(lines ? next.split('\n') : next)} />,
      );
    }
    case 'richtext': {
      const rich = (Array.isArray(value) ? value : []) as RichTextValue;
      return (
        <>
          <RichTextField
            id={id}
            label={label}
            help={help}
            error={error}
            required={required}
            kind={field.kind}
            marks={field.marks}
            value={rich}
            disabled={disabled || readOnly}
            onChange={onChange}
          />
          <Assist field={field} path={path} text={textOf(rich)} setText={(next) => onChange(richFromText(next, field.kind))} />
        </>
      );
    }
    case 'code':
      return <CodeField id={id} field={field} label={label} help={help} error={error} value={asString(value)} onChange={onChange} />;
    case 'number':
    case 'integer':
      return inField(
        <NumberInput
          value={typeof value === 'number' ? value : null}
          onChange={onChange}
          min={field.min}
          max={field.max}
          step={field.step ?? (field.type === 'integer' ? 1 : undefined)}
          integer={field.type === 'integer'}
          unit={field.unit ? labelText(field.unit, ctx.t) : undefined}
          readOnly={readOnly}
          disabled={disabled}
        />,
      );
    case 'boolean':
      return <BooleanField id={id} field={field} label={label} help={help} error={error} value={value === true} onChange={onChange} />;
    case 'select':
    case 'radio':
    case 'checkboxes':
      return <ChoiceField id={id} field={field} label={label} help={help} error={error} value={value} onChange={onChange} />;
    case 'email':
    case 'phone':
      return inField(
        <TextInput
          type={field.type === 'email' ? 'email' : 'tel'}
          autoComplete={field.type === 'email' ? 'email' : 'tel'}
          value={asString(value)}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly}
          disabled={disabled}
        />,
      );
    case 'url':
      return inField(
        <TextInput
          type={field.allowRelative || field.allowInternal ? 'text' : 'url'}
          inputMode="url"
          spellCheck={false}
          value={asString(value)}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly}
          disabled={disabled}
        />,
      );
    case 'date':
    case 'time':
      return inField(
        <TextInput
          type={field.type}
          value={asString(value)}
          onChange={(event) => onChange(event.target.value)}
          readOnly={readOnly}
          disabled={disabled}
        />,
      );
    case 'datetime':
      return <DateTimeField id={id} label={label} help={help} error={error} required={required} value={value} onChange={onChange} readOnly={readOnly} />;
    case 'color':
      return field.palette ? (
        <ThemeColorField id={id} label={label} help={help} error={error} required={required} value={asString(value)} onChange={onChange} />
      ) : (
        <ColorPicker
          id={id}
          legend={label}
          help={help}
          error={error}
          required={required}
          disabled={disabled || readOnly}
          value={asString(value)}
          onChange={onChange}
        />
      );
    case 'media':
      return (
        <MediaField
          id={id}
          label={label}
          help={help}
          error={error}
          required={required}
          accept={field.accept}
          multiple={field.multiple ?? false}
          value={value}
          disabled={disabled || readOnly}
          onChange={onChange}
        />
      );
    case 'post':
      return inField(
        <PostPicker
          value={field.multiple ? asStrings(value) : typeof value === 'string' ? value : null}
          onChange={onChange}
          multiple={field.multiple}
          postTypes={field.postTypes}
          lang={ctx.lang}
          disabled={disabled || readOnly}
        />,
      );
    case 'term': {
      const ids = Array.isArray(value) ? value.filter((v): v is number => typeof v === 'number') : typeof value === 'number' ? value : null;
      return inField(
        <TermPicker
          taxonomy={field.taxonomy}
          value={field.multiple ? (Array.isArray(ids) ? ids : []) : Array.isArray(ids) ? null : ids}
          onChange={onChange}
          multiple={field.multiple}
          lang={ctx.lang}
          disabled={disabled || readOnly}
        />,
      );
    }
    case 'user':
      return inField(
        <UserPicker value={typeof value === 'number' ? value : null} onChange={onChange} roles={field.roles} disabled={disabled || readOnly} />,
      );
    case 'icon':
      return (
        <IconPicker
          id={id}
          legend={label}
          help={help}
          error={error}
          required={required}
          value={asString(value)}
          disabled={disabled || readOnly}
          onChange={onChange}
        />
      );
    case 'secret': {
      const stored = typeof value === 'object' && value !== null && (value as { set?: unknown }).set === true;
      return inField(
        <TextInput
          type="password"
          autoComplete="new-password"
          value={asString(value)}
          placeholder={stored ? ctx.adminT('shell.form.secret_placeholder') : undefined}
          onChange={(event) => onChange(event.target.value === '' && stored ? value : event.target.value)}
          readOnly={readOnly}
          disabled={disabled}
        />,
        stored ? <p className={fieldStyles.help}>{ctx.adminT('shell.form.secret_set')}</p> : null,
      );
    }
    case 'repeater':
      return (
        <RepeaterField
          id={id}
          path={path}
          field={field}
          label={label}
          help={help}
          error={error}
          value={value}
          depth={depth}
          onChange={onChange}
        />
      );
    case 'grid':
      return <GridField id={id} field={field} label={label} help={help} error={error} value={value} onChange={onChange} />;
    case 'group':
      return (
        <FieldSet id={id} legend={label} help={help} error={error} className={styles.group}>
          <FieldList fields={field.fields} values={asRecord(value)} onChange={onChange} pathPrefix={path} depth={depth} />
        </FieldSet>
      );
    case 'static':
      return <StaticField id={id} field={field} label={label} help={help} value={Object.hasOwn(ctx.loadData, name) ? ctx.loadData[name] : loadValue} />;
    case 'file':
      return <FileField id={id} field={field} label={label} help={help} error={error} required={required} value={value} onChange={onChange} />;
    case 'hidden':
      return null;
  }
}

// Field types with a little more to them -------------------------------------------------------------------------

interface PartProps {
  id: string;
  label: ReactNode;
  help: string | undefined;
  error: string | null;
}

function CodeField({ id, field, label, help, error, value, onChange }: PartProps & {
  field: Extract<FieldSchema, { type: 'code' }>;
  value: string;
  onChange(value: string): void;
}) {
  const ctx = useFormContext();
  const session = useQuery({ ...sessionQuery, enabled: field.requiresCap !== undefined });
  const allowed = field.requiresCap === undefined || userCan(session.data?.user ?? null, field.requiresCap);
  return (
    <Field id={id} label={label} help={help} error={error} required={field.required}>
      <TextArea
        mono
        rows={8}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        value={value}
        readOnly={field.readOnly || !allowed}
        disabled={ctx.disabled}
        lang={field.language === 'text' ? undefined : 'zxx'}
        onChange={(event) => onChange(event.target.value)}
      />
      {!allowed ? <p className={fieldStyles.help}>{ctx.adminT('shell.form.code_needs_cap')}</p> : null}
    </Field>
  );
}

function BooleanField({ id, field, label, help, error, value, onChange }: PartProps & {
  field: Extract<FieldSchema, { type: 'boolean' }>;
  value: boolean;
  onChange(value: boolean): void;
}) {
  const ctx = useFormContext();
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    disabled: ctx.disabled || field.readOnly,
    'aria-describedby': describedBy,
    'aria-invalid': error ? true : undefined,
    required: field.required,
  };
  const text = (
    <>
      {label}
      {field.required ? (
        <>
          {' '}
          <span className={fieldStyles.required}>
            <span aria-hidden="true">*</span>
            <span className="fo-visually-hidden">{ctx.adminT('shell.field.required')}</span>
          </span>
        </>
      ) : null}
    </>
  );
  return (
    <div className={fieldStyles.field}>
      {field.display === 'toggle' ? (
        <Toggle {...common} label={text} checked={value} onChange={onChange} />
      ) : (
        <label className={fieldStyles.check}>
          <input {...common} type="checkbox" checked={value} onChange={(event) => onChange(event.target.checked)} />
          <span>{text}</span>
        </label>
      )}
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

type ChoiceSchema = Extract<FieldSchema, { type: 'select' | 'radio' | 'checkboxes' }>;

interface ChoiceFieldProps extends PartProps {
  field: ChoiceSchema;
  value: unknown;
  onChange(value: unknown): void;
}

function ChoiceField(props: ChoiceFieldProps) {
  const ctx = useFormContext();
  const fixed = fixedOptions(props.field.options, ctx.t, ctx.adminT);
  if (fixed !== null) return <ChoiceView {...props} options={fixed} status="ready" />;
  return <RemoteChoiceField {...props} source={props.field.options as RemoteSource} />;
}

function RemoteChoiceField(props: ChoiceFieldProps & { source: RemoteSource }) {
  const ctx = useFormContext();
  const services = useFieldServices();
  const { options, status } = useRemoteOptions(props.source, { routeBase: services.routeBase ?? '', lang: ctx.lang });
  return <ChoiceView {...props} options={options} status={status} />;
}

function ChoiceView({ id, field, label, help, error, value, onChange, options, status }: ChoiceFieldProps & {
  options: ChoiceOption[];
  status: 'ready' | 'loading' | 'error';
}) {
  const ctx = useFormContext();
  const disabled = ctx.disabled || field.readOnly;
  const note =
    status === 'loading' ? ctx.adminT('shell.form.options_loading') : status === 'error' ? ctx.adminT('shell.form.options_error') : null;
  const fullHelp = note ? (help ? `${help} ${note}` : note) : help;
  const many = field.type === 'checkboxes' || (field.type === 'select' && field.multiple === true);
  if (many) {
    return (
      <CheckboxGroup
        id={id}
        legend={label}
        help={fullHelp}
        error={error}
        required={field.required}
        disabled={disabled}
        options={options}
        value={asStrings(value)}
        onChange={onChange}
      />
    );
  }
  const current = asString(value);
  // A stored value the list does not have (yet) stays visible instead of silently changing.
  const withCurrent = current !== '' && !options.some((o) => o.value === current) ? [...options, { value: current, label: current }] : options;
  if (field.type === 'radio') {
    return (
      <RadioGroup
        id={id}
        legend={label}
        help={fullHelp}
        error={error}
        required={field.required}
        disabled={disabled}
        options={withCurrent}
        value={current}
        onChange={onChange}
      />
    );
  }
  return (
    <Field id={id} label={label} help={fullHelp} error={error} required={field.required}>
      <Select
        options={withCurrent}
        placeholder={ctx.adminT('shell.form.choose')}
        value={current}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function DateTimeField({ id, label, help, error, required, value, onChange, readOnly }: PartProps & {
  required: boolean;
  value: unknown;
  onChange(value: number | null): void;
  readOnly: boolean;
}) {
  const ctx = useFormContext();
  const { timeZone } = useI18n();
  const shown = typeof value === 'number' ? toZonedInput(value, timeZone) : '';
  return (
    <Field id={id} label={label} help={help} error={error} required={required}>
      <TextInput
        type="datetime-local"
        value={shown}
        readOnly={readOnly}
        disabled={ctx.disabled}
        aria-describedby={`${id}-zone`}
        onChange={(event) => onChange(event.target.value === '' ? null : fromZonedInput(event.target.value, timeZone))}
      />
      <p className={fieldStyles.help} id={`${id}-zone`}>
        {ctx.adminT('shell.form.time_zone', { zone: timeZone })}
      </p>
    </Field>
  );
}

interface ThemeResponse {
  tokens?: { palette?: PaletteColor[] };
}

/** A colour field with `palette: true`: the active theme's palette from GET /api/v1/theme (7.4) first. */
function ThemeColorField({ id, label, help, error, required, value, onChange }: PartProps & {
  required: boolean;
  value: string;
  onChange(value: string): void;
}) {
  const ctx = useFormContext();
  const theme = useQuery({
    queryKey: ['theme'],
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => api.get<ThemeResponse>('/theme', { signal }),
  });
  const palette = theme.data?.tokens?.palette ?? [];
  return (
    <ColorPicker
      id={id}
      legend={label}
      help={help}
      error={error}
      required={required}
      disabled={ctx.disabled}
      palette={palette}
      value={value}
      onChange={onChange}
    />
  );
}

function StaticField({ id, field, label, help, value }: Omit<PartProps, 'error'> & {
  field: Extract<FieldSchema, { type: 'static' }>;
  value: unknown;
}) {
  const ctx = useFormContext();
  const labelId = `${id}-label`;
  let body: ReactNode = null;
  if (field.format === 'image') {
    const src = asString(value);
    const ok = /^(https?:\/\/|\/(?!\/)|data:image\/png;base64,)/i.test(src);
    body = ok ? <img className={styles.staticImage} src={src} alt="" /> : null;
  } else if (field.format === 'link') {
    const link = asRecord(value);
    const href = asString(link['href']);
    const text = asString(link['label']) || href;
    const ok = /^(https?:\/\/|\/(?!\/)|mailto:)/i.test(href);
    body = ok ? <a href={href}>{text}</a> : <span>{text}</span>;
  } else if (field.format === 'code') {
    body = (
      <pre className={styles.staticCode} tabIndex={0} aria-labelledby={labelId}>
        <code>{typeof value === 'string' ? value : JSON.stringify(value ?? '', null, 2)}</code>
      </pre>
    );
  } else {
    body = <p className={styles.staticText}>{value === undefined || value === null ? '' : String(value)}</p>;
  }
  return (
    <div className={fieldStyles.field} id={id}>
      <span className={fieldStyles.label} id={labelId}>
        {label}
      </span>
      {body ?? <p className={styles.staticText}>{ctx.adminT('shell.form.static_empty')}</p>}
      {help ? <p className={fieldStyles.help}>{help}</p> : null}
    </div>
  );
}

/** The file input, with the id, description and error state of its Field. */
function FileInput({ inputRef, accept, disabled, describedBy, onChange }: {
  inputRef: RefObject<HTMLInputElement | null>;
  accept: string | undefined;
  disabled: boolean | undefined;
  describedBy: string;
  onChange(value: File | null): void;
}) {
  const attrs = useControlAttrs({ 'aria-describedby': describedBy });
  return (
    <input
      {...attrs}
      ref={inputRef}
      type="file"
      className={styles.file}
      accept={accept}
      disabled={disabled}
      onChange={(event) => onChange(event.target.files?.[0] ?? null)}
    />
  );
}

function FileField({ id, field, label, help, error, required, value, onChange }: PartProps & {
  field: Extract<FieldSchema, { type: 'file' }>;
  required: boolean;
  value: unknown;
  onChange(value: File | null): void;
}) {
  const ctx = useFormContext();
  const { formatNumber } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const limitId = `fo-file-${useId()}`;
  const file = value instanceof File ? value : null;
  return (
    <Field id={id} label={label} help={help} error={error} required={required}>
      <FileInput
        inputRef={inputRef}
        accept={field.accept?.join(',')}
        disabled={ctx.disabled || field.readOnly}
        describedBy={limitId}
        onChange={onChange}
      />
      <p className={fieldStyles.help} id={limitId}>
        {ctx.adminT('shell.form.file_limit', { size: formatNumber(field.maxMb) })}
      </p>
      {file ? (
        <p className={styles.fileChosen}>
          <span>{ctx.adminT('shell.form.file_chosen', { name: file.name, size: formatNumber(Math.ceil(file.size / 1024)) })}</span>
          <IconButton
            icon={X}
            label={ctx.adminT('shell.form.file_clear')}
            onClick={() => {
              if (inputRef.current) inputRef.current.value = '';
              onChange(null);
            }}
          />
        </p>
      ) : null}
    </Field>
  );
}
