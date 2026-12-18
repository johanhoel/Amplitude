import { ROLE_CAPABILITIES } from '@folio/shared/caps';
import { FIELD_TYPES, type FieldSchema } from '@folio/shared/fields';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEnglishTranslate } from '../../src/app/i18n';
import { AnnouncerProvider, LiveRegion } from '../../src/ui/LiveRegion';
import { FieldServicesProvider, SchemaForm, formErrorsOf, schemaFieldId, validateFields, type SchemaFormProps } from '../../src/ui/SchemaForm';

const t = createEnglishTranslate();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://localhost');
      const path = url.pathname.replace('/api/v1', '');
      calls.push(`${path}${url.search}`);
      switch (path) {
        case '/session':
          return json({
            user: { id: 1, login: 'demo', email: 'demo@example.com', displayName: 'Demo', role: 'editor', locale: 'en', caps: [...ROLE_CAPABILITIES.editor], avatarUrl: null, colorScheme: 'system' },
            csrf: 'c',
            adminLanguage: 'en',
          });
        case '/post-types':
          return json({ post: { labels: { plural: 'Posts' } }, page: { labels: { plural: 'Pages' } } });
        case '/theme':
          return json({ tokens: { palette: [{ slug: 'primary', name: 'Primary', color: '#1d4ed8' }] }, layouts: { wide: { label: 'Wide' } }, menuLocations: {} });
        case '/ext/shop/currencies':
          return json([{ value: 'eur', label: 'Euro' }, { value: 'sek', label: 'Swedish krona' }]);
        case '/media':
          return json({
            items: [
              { id: 7, kind: 'image', mime: 'image/png', url: '/media/7.png', originalName: 'garden.png', width: 10, height: 10, filesize: 100, sizes: {}, title: 'Garden', alt: '', caption: '', description: '', focal: { x: 0.5, y: 0.5 }, edited: false, authorId: 1, attachedPostId: null, createdAt: 0 },
            ],
            total: 1,
            page: 1,
            perPage: 24,
          });
        default:
          return json({ items: [], total: 0, page: 1, perPage: 20 });
      }
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Wrap({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <AnnouncerProvider>
        {children}
        <LiveRegion />
      </AnnouncerProvider>
    </QueryClientProvider>
  );
}

/** A SchemaForm that keeps its values, with the values printed as JSON for the checks. */
function Form({ initial = {}, ...props }: Omit<SchemaFormProps, 'values' | 'onChange'> & { initial?: Record<string, unknown> }) {
  const [values, setValues] = useState<Record<string, unknown>>(initial);
  return (
    <>
      <SchemaForm {...props} values={values} onChange={setValues} />
      <output data-testid="values">{JSON.stringify(values)}</output>
    </>
  );
}

function values(): Record<string, unknown> {
  return JSON.parse(screen.getByTestId('values').textContent ?? '{}') as Record<string, unknown>;
}

const EVERY: Record<string, FieldSchema> = {
  title: { type: 'text', label: '=Title', required: true, help: '=Shown at the top.' },
  summary: { type: 'textarea', label: '=Summary' },
  hosts: { type: 'textarea', label: '=Allowed hosts', lines: true },
  intro: { type: 'richtext', label: '=Intro', kind: 'inline', marks: ['bold', 'link'] },
  css: { type: 'code', label: '=Custom CSS', language: 'css' },
  html: { type: 'code', label: '=Raw HTML', language: 'html', requiresCap: 'unfiltered_html' },
  width: { type: 'number', label: '=Width', unit: '=px', min: 0, width: 'half' },
  count: { type: 'integer', label: '=Count', width: 'half' },
  show: { type: 'boolean', label: '=Show the date' },
  sticky: { type: 'boolean', label: '=Sticky', display: 'toggle' },
  order: { type: 'select', label: '=Order', options: [{ value: 'asc', label: '=Oldest first' }, { value: 'desc', label: '=Newest first' }] },
  tags: { type: 'select', label: '=Show on', multiple: true, options: [{ value: 'home', label: '=Home' }, { value: 'blog', label: '=Blog' }] },
  size: { type: 'radio', label: '=Size', options: [{ value: 's', label: '=Small' }, { value: 'l', label: '=Large' }] },
  parts: { type: 'checkboxes', label: '=Parts', options: [{ value: 'a', label: '=Author' }, { value: 'd', label: '=Date' }] },
  role: { type: 'select', label: '=Role', options: 'roles' },
  types: { type: 'select', label: '=Post type', options: 'postTypes' },
  currency: { type: 'select', label: '=Currency', options: { route: '/currencies' } },
  email: { type: 'email', label: '=Email' },
  phone: { type: 'phone', label: '=Phone' },
  link: { type: 'url', label: '=Link' },
  path: { type: 'url', label: '=Path', allowRelative: true },
  day: { type: 'date', label: '=Day' },
  at: { type: 'time', label: '=At' },
  when: { type: 'datetime', label: '=When' },
  accent: { type: 'color', label: '=Accent' },
  brand: { type: 'color', label: '=Brand color', palette: true },
  logo: { type: 'media', label: '=Logo', accept: ['image'] },
  related: { type: 'post', label: '=Related', multiple: true },
  category: { type: 'term', label: '=Category', taxonomy: 'category' },
  owner: { type: 'user', label: '=Owner' },
  icon: { type: 'icon', label: '=Icon' },
  key: { type: 'secret', label: '=API key' },
  links: { type: 'repeater', label: '=Links', itemLabel: '=Link', fields: { label: { type: 'text', label: '=Label' } } },
  table: { type: 'grid', label: '=Prices', cell: 'text', headerRow: true },
  address: { type: 'group', label: '=Address', fields: { city: { type: 'text', label: '=City' } } },
  note: { type: 'static', label: '=Last run', format: 'text' },
  upload: { type: 'file', label: '=Import file', accept: ['.csv'], maxMb: 2 },
  secretId: { type: 'hidden', label: '=Id' },
};

/** The fields of EVERY in groups, so no render holds them all. */
const GROUPS = {
  text: ['title', 'summary', 'hosts', 'intro', 'css', 'html', 'width', 'count', 'email', 'phone', 'link', 'path', 'day', 'at', 'when', 'key', 'note', 'upload', 'secretId'],
  choice: ['show', 'sticky', 'order', 'tags', 'size', 'parts', 'role', 'types', 'currency'],
  picker: ['accent', 'brand', 'logo', 'related', 'category', 'owner'],
  // A hundred icon radios: on their own, so the palette radios above are found without walking them.
  icon: ['icon'],
  composite: ['links', 'table', 'address'],
} as const;

function renderGroup(group: keyof typeof GROUPS, props: { loadData?: Record<string, unknown>; initial?: Record<string, unknown> } = {}) {
  const fields = Object.fromEntries(GROUPS[group].map((name) => [name, EVERY[name] as FieldSchema]));
  return render(
    <Wrap>
      <FieldServicesProvider value={{ routeBase: '/ext/shop' }}>
        <Form fields={fields} {...props} />
      </FieldServicesProvider>
    </Wrap>,
  );
}

describe('SchemaForm', () => {
  it('covers every field type of PLAN 9.5', () => {
    const covered = new Set(Object.values(EVERY).map((f) => f.type));
    expect([...FIELD_TYPES].filter((type) => !covered.has(type))).toEqual([]);
  });

  it('renders a labelled control for every type, in the groups below', () => {
    expect(Object.values(GROUPS).flat().sort()).toEqual(Object.keys(EVERY).sort());
  });

  // One form of every type in one render made each role query walk some 1,200 nodes, a hundred icon radios among
  // them; under the full parallel run that took the test past its time limit. Each group renders its own fields.
  it('renders labelled text, number, date and file controls', () => {
    renderGroup('text', { loadData: { note: 'Yesterday at noon' }, initial: { key: { set: true }, intro: [{ type: 'text', text: 'Hello' }] } });
    const box = (name: RegExp | string) => screen.getByRole('textbox', { name });
    expect(box(/Title/).id).toBe('fo-sf-title');
    expect(box(/Title/).getAttribute('aria-describedby')).toBe('fo-sf-title-help');
    expect(box('Summary').tagName).toBe('TEXTAREA');
    expect(box('Allowed hosts').tagName).toBe('TEXTAREA');
    const intro = box('Intro');
    expect(intro.getAttribute('contenteditable')).toBe('true');
    expect(intro.textContent).toBe('Hello');
    expect(screen.getByRole('toolbar', { name: 'Text formatting' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bold' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Italic' })).toBeNull();
    expect(box('Custom CSS').tagName).toBe('TEXTAREA');
    expect(box('Width').getAttribute('aria-describedby')).toContain(screen.getByText('px').id);
    expect(box('Count')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Email' }).getAttribute('type')).toBe('email');
    expect(screen.getByLabelText('Phone').getAttribute('type')).toBe('tel');
    expect(screen.getByRole('textbox', { name: 'Link' }).getAttribute('type')).toBe('url');
    expect(screen.getByLabelText('Path').getAttribute('type')).toBe('text');
    expect(screen.getByLabelText('Day').getAttribute('type')).toBe('date');
    expect(screen.getByLabelText('At').getAttribute('type')).toBe('time');
    expect(screen.getByLabelText('When').getAttribute('type')).toBe('datetime-local');
    const key = screen.getByLabelText('API key') as HTMLInputElement;
    expect(key.type).toBe('password');
    expect(key.value).toBe('');
    expect(screen.getByText('A value is stored. Leave the field empty to keep it.')).toBeTruthy();
    expect(screen.getByText('Yesterday at noon')).toBeTruthy();
    const file = screen.getByLabelText('Import file') as HTMLInputElement;
    expect(file.type).toBe('file');
    expect(file.accept).toBe('.csv');
    expect(file.getAttribute('aria-describedby')).toBe(screen.getByText('Up to 2 MB.').id);
    expect(screen.queryByText('Id')).toBeNull();
  });

  it('renders labelled choice controls, with options from the server and a plugin route', async () => {
    renderGroup('choice');
    expect(screen.getByRole('checkbox', { name: 'Show the date' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Sticky' })).toBeTruthy();
    expect(within(screen.getByRole('combobox', { name: 'Order' })).getAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('group', { name: 'Show on' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Size' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Parts' })).toBeTruthy();
    expect(within(screen.getByRole('combobox', { name: 'Role' })).getByRole('option', { name: 'Administrator' })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole('combobox', { name: 'Post type' })).getByRole('option', { name: 'Pages' })).toBeTruthy());
    await waitFor(() => expect(within(screen.getByRole('combobox', { name: 'Currency' })).getByRole('option', { name: 'Euro' })).toBeTruthy());
    expect(calls).toContain('/ext/shop/currencies');
  });

  it('renders labelled color, media and picker controls', async () => {
    renderGroup('picker');
    expect(screen.getByRole('group', { name: 'Accent' })).toBeTruthy();
    expect(await screen.findByRole('radio', { name: 'Primary' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Logo' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose from the media library' }).id).toBe('fo-sf-logo');
    expect(screen.getByRole('combobox', { name: 'Related' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Category' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Owner' })).toBeTruthy();
  });

  it('renders the icon picker as a labelled radio group', () => {
    renderGroup('icon');
    expect(screen.getByRole('radiogroup', { name: 'Icon' })).toBeTruthy();
  });

  it('renders repeaters, grids and groups as labelled groups', () => {
    renderGroup('composite');
    expect(screen.getByRole('group', { name: 'Links' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Prices' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Address' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'City' }).id).toBe('fo-sf-address-city');
  });

  it('makes a code field that needs a capability read-only for users without it', async () => {
    render(
      <Wrap>
        <Form fields={{ html: EVERY['html'] as FieldSchema, css: EVERY['css'] as FieldSchema }} />
      </Wrap>,
    );
    await waitFor(() => expect(calls).toContain('/session'));
    const html = screen.getByRole('textbox', { name: 'Raw HTML' }) as HTMLTextAreaElement;
    await waitFor(() => expect(screen.getByText('Only users who may post unfiltered HTML can change this field.')).toBeTruthy());
    expect(html.readOnly).toBe(true);
    expect((screen.getByRole('textbox', { name: 'Custom CSS' }) as HTMLTextAreaElement).readOnly).toBe(false);
  });

  it('writes the value shape of each type', () => {
    render(
      <Wrap>
        <Form
          fields={{
            title: EVERY['title'] as FieldSchema,
            hosts: EVERY['hosts'] as FieldSchema,
            width: EVERY['width'] as FieldSchema,
            show: EVERY['show'] as FieldSchema,
            tags: EVERY['tags'] as FieldSchema,
            size: EVERY['size'] as FieldSchema,
            key: EVERY['key'] as FieldSchema,
            address: EVERY['address'] as FieldSchema,
          }}
          initial={{ key: { set: true } }}
        />
      </Wrap>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: /Title/ }), { target: { value: 'Opening hours' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Allowed hosts' }), { target: { value: 'a.example\nb.example' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Width' }), { target: { value: '640' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show the date' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Blog' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Large' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'City' }), { target: { value: 'Uppsala' } });
    expect(values()).toEqual({
      title: 'Opening hours',
      hosts: ['a.example', 'b.example'],
      width: 640,
      show: true,
      tags: ['blog'],
      size: 'l',
      key: { set: true },
      address: { city: 'Uppsala' },
    });
    const key = screen.getByLabelText('API key');
    fireEvent.change(key, { target: { value: 'new-secret' } });
    expect(values()['key']).toBe('new-secret');
    fireEvent.change(key, { target: { value: '' } });
    expect(values()['key']).toBe('');
  });

  it('shows a field only while its showIf holds', () => {
    render(
      <Wrap>
        <Form
          fields={{
            mode: { type: 'radio', label: '=Mode', options: [{ value: 'auto', label: '=Automatic' }, { value: 'manual', label: '=Manual' }] },
            every: { type: 'integer', label: '=Every n days', showIf: { field: 'mode', equals: 'auto' } },
          }}
          initial={{ mode: 'manual' }}
        />
      </Wrap>,
    );
    expect(screen.queryByRole('textbox', { name: 'Every n days' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Automatic' }));
    expect(screen.getByRole('textbox', { name: 'Every n days' })).toBeTruthy();
  });

  it('groups fields into sections with headings, loose fields first, through the given t()', () => {
    const pluginT = (key: string) => ({ 'shop.section.money': 'Money', 'shop.field.name': 'Shop name', 'shop.field.vat': 'VAT rate' })[key] ?? key;
    render(
      <Wrap>
        <Form
          t={pluginT}
          fields={{ name: { type: 'text', label: 'shop.field.name' }, vat: { type: 'number', label: 'shop.field.vat', unit: '=%' } }}
          sections={[{ title: 'shop.section.money', fields: ['vat'] }]}
        />
      </Wrap>,
    );
    const section = screen.getByRole('region', { name: 'Money' });
    expect(within(section).getByRole('textbox', { name: 'VAT rate' })).toBeTruthy();
    expect(within(section).queryByRole('textbox', { name: 'Shop name' })).toBeNull();
    const name = screen.getByRole('textbox', { name: 'Shop name' });
    expect(name.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('marks translatable fields with the content language', () => {
    render(
      <Wrap>
        <Form fields={{ tagline: { type: 'text', label: '=Tagline', translatable: true } }} lang="sv" />
      </Wrap>,
    );
    expect(screen.getByRole('textbox', { name: 'Tagline Saved per language, now sv' })).toBeTruthy();
  });

  it('hands assist fields to renderAssist with a setter', () => {
    render(
      <Wrap>
        <Form
          fields={{ description: { type: 'textarea', label: '=Description', assist: true }, plain: { type: 'text', label: '=Plain' } }}
          initial={{ description: 'Old' }}
          renderAssist={(field) => (
            <button type="button" onClick={() => field.setValue(`${field.value} and new`)}>
              Assist {field.key}
            </button>
          )}
        />
      </Wrap>,
    );
    expect(screen.queryByRole('button', { name: 'Assist plain' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Assist description' }));
    expect(values()['description']).toBe('Old and new');
  });

  it('disables every control when disabled', () => {
    render(
      <Wrap>
        <Form fields={{ title: EVERY['title'] as FieldSchema, show: EVERY['show'] as FieldSchema }} disabled />
      </Wrap>,
    );
    expect((screen.getByRole('textbox', { name: /Title/ }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Show the date' }) as HTMLInputElement).disabled).toBe(true);
  });
});

describe('richtext field', () => {
  const fields: Record<string, FieldSchema> = { intro: { type: 'richtext', label: '=Intro', kind: 'inline', marks: ['bold', 'link'] } };

  it('keeps the same editor when an error comes, and shows a value set from outside', async () => {
    function Demo() {
      const [vals, setVals] = useState<Record<string, unknown>>({ intro: [{ type: 'text', text: 'Hello' }] });
      const [errors, setErrors] = useState<Record<string, string>>({});
      return (
        <>
          <SchemaForm fields={fields} values={vals} onChange={setVals} errors={errors} />
          <button type="button" onClick={() => setErrors({ intro: 'Too long.' })}>
            Fail
          </button>
          <button type="button" onClick={() => setVals({ intro: [{ type: 'text', text: 'Reset text' }] })}>
            Reset
          </button>
        </>
      );
    }
    render(
      <Wrap>
        <Demo />
      </Wrap>,
    );
    const editor = screen.getByRole('textbox', { name: 'Intro' });
    expect(editor.getAttribute('aria-multiline')).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }));
    await waitFor(() => expect(editor.getAttribute('aria-invalid')).toBe('true'));
    expect(editor.getAttribute('aria-describedby')).toBe('fo-sf-intro-error');
    expect(screen.getByRole('textbox', { name: 'Intro' })).toBe(editor);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() => expect(editor.textContent).toBe('Reset text'));
  });

  it('asks for a link address in a popover and refuses one the renderer would drop', () => {
    const outer = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <Wrap>
        <form onSubmit={outer}>
          <Form fields={fields} initial={{ intro: [{ type: 'text', text: 'Hello' }] }} />
        </form>
      </Wrap>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));
    const dialog = screen.getByRole('dialog', { name: 'Link' });
    const address = within(dialog).getByRole('textbox', { name: 'Link address' });
    expect(document.activeElement).toBe(address);
    fireEvent.change(address, { target: { value: 'javascript:alert(1)' } });
    expect(address.getAttribute('aria-invalid')).toBe('true');
    expect((within(dialog).getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(address, { target: { value: 'https://example.com/menu' } });
    fireEvent.submit(address.closest('form') as HTMLFormElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('repeater, grid and media fields', () => {
  it('adds, moves and removes repeater items with buttons and announces each change', async () => {
    render(
      <Wrap>
        <Form fields={{ links: { ...(EVERY['links'] as FieldSchema), maxItems: 3 } as FieldSchema }} initial={{ links: [{ label: 'Home' }, { label: 'Blog' }] }} />
      </Wrap>,
    );
    const list = screen.getByRole('group', { name: 'Links' });
    expect(within(list).getAllByRole('textbox', { name: 'Label' }).map((i) => (i as HTMLInputElement).value)).toEqual(['Home', 'Blog']);
    fireEvent.click(screen.getByRole('button', { name: 'Move Link 2 up' }));
    expect(values()['links']).toEqual([{ label: 'Blog' }, { label: 'Home' }]);
    await waitFor(() => expect(document.querySelector('[aria-live="polite"]')?.textContent).toBe('Link 2 moved to position 1 of 2.'));
    fireEvent.click(screen.getByRole('button', { name: 'Add Link' }));
    expect((values()['links'] as unknown[]).length).toBe(3);
    await waitFor(() => expect(document.activeElement).toBe(within(list).getAllByRole('textbox', { name: 'Label' })[2]));
    expect((screen.getByRole('button', { name: 'Add Link' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Link 1' }));
    expect(values()['links']).toEqual([{ label: 'Home' }, { label: '' }]);
    expect(screen.getByRole('button', { name: 'Drag Link 1' })).toBeTruthy();
  });

  it('gives repeater item fields their own ids for error links', () => {
    render(
      <Wrap>
        <Form fields={{ links: EVERY['links'] as FieldSchema }} initial={{ links: [{ label: '' }] }} errors={{ 'links.0.label': 'Enter a label.' }} />
      </Wrap>,
    );
    const input = screen.getByRole('textbox', { name: 'Label' });
    expect(input.id).toBe(schemaFieldId('links.0.label'));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Enter a label.').id).toBe(`${input.id}-error`);
  });

  it('edits grid cells and adds rows and columns', () => {
    render(
      <Wrap>
        <Form fields={{ table: EVERY['table'] as FieldSchema }} initial={{ table: [['Item', 'Price'], ['Tea', '3']] }} />
      </Wrap>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Row 1, column 2' }), { target: { value: '4' } });
    expect(values()['table']).toEqual([['Item', 'Price'], ['Tea', '4']]);
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add column' }));
    expect(values()['table']).toEqual([
      ['Item', 'Price', ''],
      ['Tea', '4', ''],
      ['', '', ''],
    ]);
    expect(screen.getByRole('textbox', { name: 'Header, column 3' })).toBeTruthy();
  });

  it('chooses media in the library dialog and lists it with a Remove button', async () => {
    render(
      <Wrap>
        <Form fields={{ logo: EVERY['logo'] as FieldSchema }} />
      </Wrap>,
    );
    expect(screen.getByText('Nothing chosen.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the media library' }));
    const dialog = await screen.findByRole('dialog', { name: 'Choose media' });
    fireEvent.click(await within(dialog).findByRole('radio', { name: 'Garden' }));
    expect(calls.some((c) => c.startsWith('/media?kind=image'))).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));
    expect(values()['logo']).toBe(7);
    expect(await screen.findByRole('button', { name: 'Remove Garden' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Garden' }));
    expect(values()['logo']).toBeNull();
  });

  it('uses the media picker a screen registers', () => {
    const Picker = vi.fn(({ onSelect }: { onSelect(m: { id: number }[]): void }) => (
      <button type="button" onClick={() => onSelect([{ id: 42 }])}>
        Pick from the custom picker
      </button>
    ));
    render(
      <Wrap>
        <FieldServicesProvider value={{ MediaPicker: Picker as never }}>
          <Form fields={{ logo: EVERY['logo'] as FieldSchema }} />
        </FieldServicesProvider>
      </Wrap>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose from the media library' }));
    expect(Picker.mock.calls[0]?.[0]).toMatchObject({ open: true, accept: ['image'], multiple: false });
    fireEvent.click(screen.getByRole('button', { name: 'Pick from the custom picker' }));
    expect(values()['logo']).toBe(42);
  });
});

describe('validation and the error summary', () => {
  const fields: Record<string, FieldSchema> = {
    title: { type: 'text', label: '=Title', required: true },
    email: { type: 'email', label: '=Email' },
    links: { type: 'repeater', label: '=Links', fields: { url: { type: 'url', label: '=Address', required: true } } },
    upload: { type: 'file', label: '=Import file', accept: ['.csv'], maxMb: 1 },
  };

  it('checks values with fieldsToZod and gives admin messages by path', () => {
    const big = new File(['x'.repeat(10)], 'data.txt', { type: 'text/plain' });
    const errors = validateFields(fields, { title: '', email: 'not an address', links: [{ url: '' }], upload: big }, t);
    expect(Object.keys(errors).sort()).toEqual(['email', 'links.0.url', 'title', 'upload']);
    expect(errors['upload']).toBe(t('server.validation.invalid_format'));
    expect(validateFields(fields, { title: 'Hello', email: 'demo@example.com', links: [] }, t)).toEqual({});
  });

  it('leaves a stored secret out of the check', () => {
    expect(validateFields({ key: { type: 'secret', label: '=Key', required: true } }, { key: { set: true } }, t)).toEqual({});
  });

  it('orders summary entries as the form shows them and links each to its control', () => {
    const errors = { 'links.0.url': 'Enter an address.', title: 'Enter a title.' };
    expect(formErrorsOf(fields, errors, t)).toEqual([
      { fieldId: 'fo-sf-title', message: 'Title: Enter a title.' },
      { fieldId: 'fo-sf-links-0-url', message: 'Address: Enter an address.' },
    ]);
  });

  it('shows the summary after a submit, focuses it and moves focus to a field from a link', () => {
    function Demo() {
      const [vals, setVals] = useState<Record<string, unknown>>({ title: '', links: [{ url: '' }] });
      const [errors, setErrors] = useState<Record<string, string>>({});
      const [submits, setSubmits] = useState(0);
      return (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setErrors(validateFields(fields, vals, t));
            setSubmits((n) => n + 1);
          }}
        >
          <SchemaForm fields={fields} values={vals} onChange={setVals} errors={errors} submitCount={submits} />
          <button type="submit">Save</button>
        </form>
      );
    }
    render(
      <Wrap>
        <Demo />
      </Wrap>,
    );
    expect(screen.queryByRole('heading', { name: /problem/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const heading = screen.getByRole('heading', { name: 'There are 2 problems with this form' });
    expect(document.activeElement).toBe(heading.closest('[tabindex]'));
    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.textContent?.split(':')[0])).toEqual(['Title', 'Address']);
    fireEvent.click(links[1] as HTMLElement);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: /Address/ }));
    const title = screen.getByRole('textbox', { name: /Title/ });
    expect(title.getAttribute('aria-invalid')).toBe('true');
    expect(title.getAttribute('aria-describedby')).toBe('fo-sf-title-error');
  });
});
