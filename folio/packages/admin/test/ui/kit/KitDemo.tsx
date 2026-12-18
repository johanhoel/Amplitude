// A page with every part of the UI kit, for the axe check (kit/axe.mjs) and for looking at the parts side by side.
// The API routes the parts call are answered by a small fake in main.tsx; no server runs.
import type { FieldSchema } from '@folio/shared/fields';
import { Bold, Inbox, Italic, Link } from 'lucide-react';
import { useRef, useState } from 'react';
import { createEnglishTranslate } from '../../../src/app/i18n';
import { Button } from '../../../src/ui/Button';
import { CheckboxGroup, RadioGroup } from '../../../src/ui/ChoiceGroup';
import { ColorPicker } from '../../../src/ui/ColorPicker';
import { Combobox } from '../../../src/ui/Combobox';
import { ConfirmDialog } from '../../../src/ui/ConfirmDialog';
import { EmptyState } from '../../../src/ui/EmptyState';
import { Field } from '../../../src/ui/Field';
import { IconButton } from '../../../src/ui/IconButton';
import { IconPicker } from '../../../src/ui/IconPicker';
import { ListTable, type ListSort, type RowId } from '../../../src/ui/ListTable';
import { MENU_SEPARATOR, MenuButton } from '../../../src/ui/Menu';
import { Modal } from '../../../src/ui/Modal';
import { Notice } from '../../../src/ui/Notice';
import { NumberInput } from '../../../src/ui/NumberInput';
import { Pagination } from '../../../src/ui/Pagination';
import { Panel, PanelBody } from '../../../src/ui/Panel';
import { Popover } from '../../../src/ui/Popover';
import { RangeControl } from '../../../src/ui/RangeControl';
import { SchemaForm, validateFields } from '../../../src/ui/SchemaForm';
import { SearchBox } from '../../../src/ui/SearchBox';
import { Select } from '../../../src/ui/Select';
import { Spinner } from '../../../src/ui/Spinner';
import { StatusChip } from '../../../src/ui/StatusChip';
import { Tabs } from '../../../src/ui/Tabs';
import { TextArea } from '../../../src/ui/TextArea';
import { TextInput } from '../../../src/ui/TextInput';
import { useToast } from '../../../src/ui/Toast';
import { Toggle } from '../../../src/ui/Toggle';
import { Toolbar, ToolbarSeparator } from '../../../src/ui/Toolbar';
import { Tooltip } from '../../../src/ui/Tooltip';

const t = createEnglishTranslate();

const FIELDS: Record<string, FieldSchema> = {
  title: { type: 'text', label: '=Title', required: true, help: '=Shown at the top of the page.' },
  summary: { type: 'textarea', label: '=Summary', width: 'half' },
  hosts: { type: 'textarea', label: '=Allowed hosts', lines: true, width: 'half' },
  intro: { type: 'richtext', label: '=Intro', kind: 'paragraphs', marks: ['bold', 'italic', 'link'] },
  css: { type: 'code', label: '=Custom CSS', language: 'css' },
  width: { type: 'number', label: '=Width', unit: '=px', min: 0, width: 'third' },
  count: { type: 'integer', label: '=Posts per page', min: 1, max: 50, width: 'third' },
  email: { type: 'email', label: '=Email', width: 'third' },
  show: { type: 'boolean', label: '=Show the date' },
  sticky: { type: 'boolean', label: '=Sticky', display: 'toggle' },
  order: { type: 'select', label: '=Order', options: [{ value: 'asc', label: '=Oldest first' }, { value: 'desc', label: '=Newest first' }], width: 'half' },
  role: { type: 'select', label: '=Role', options: 'roles', width: 'half' },
  size: { type: 'radio', label: '=Size', options: [{ value: 's', label: '=Small' }, { value: 'l', label: '=Large' }], width: 'half' },
  parts: { type: 'checkboxes', label: '=Parts', options: [{ value: 'a', label: '=Author' }, { value: 'd', label: '=Date' }], width: 'half' },
  phone: { type: 'phone', label: '=Phone', width: 'third' },
  link: { type: 'url', label: '=Link', width: 'third' },
  day: { type: 'date', label: '=Day', width: 'third' },
  at: { type: 'time', label: '=At', width: 'half' },
  when: { type: 'datetime', label: '=When', width: 'half' },
  accent: { type: 'color', label: '=Accent color', palette: true },
  logo: { type: 'media', label: '=Logo', accept: ['image'] },
  related: { type: 'post', label: '=Related pages', multiple: true },
  category: { type: 'term', label: '=Category', taxonomy: 'category', width: 'half' },
  owner: { type: 'user', label: '=Owner', width: 'half' },
  icon: { type: 'icon', label: '=Icon' },
  key: { type: 'secret', label: '=API key' },
  links: { type: 'repeater', label: '=Links', itemLabel: '=Link', fields: { label: { type: 'text', label: '=Label', width: 'half' }, url: { type: 'url', label: '=Address', required: true, width: 'half' } } },
  table: { type: 'grid', label: '=Prices', cell: 'text', headerRow: true },
  address: { type: 'group', label: '=Address', fields: { street: { type: 'text', label: '=Street', width: 'half' }, city: { type: 'text', label: '=City', width: 'half' } } },
  lastRun: { type: 'static', label: '=Last run', format: 'text' },
  upload: { type: 'file', label: '=Import file', accept: ['.csv'], maxMb: 2 },
};

interface Row {
  id: number;
  title: string;
  author: string;
  status: string;
}

const ROWS: Row[] = [
  { id: 1, title: 'Opening hours', author: 'Demo Editor', status: 'Published' },
  { id: 2, title: 'Summer menu', author: 'Demo Author', status: 'Draft' },
  { id: 3, title: 'Garden party', author: 'Demo Editor', status: 'Scheduled' },
];

function SchemaFormDemo() {
  const [values, setValues] = useState<Record<string, unknown>>({
    hosts: ['a.example', 'b.example'],
    key: { set: true },
    links: [{ label: 'Home', url: '/' }],
    table: [
      ['Item', 'Price'],
      ['Tea', '3'],
    ],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submits, setSubmits] = useState(0);
  return (
    <form
      noValidate
      data-demo="schema-form"
      onSubmit={(event) => {
        event.preventDefault();
        setErrors(validateFields(FIELDS, values, t));
        setSubmits((n) => n + 1);
      }}
    >
      <SchemaForm fields={FIELDS} values={values} onChange={setValues} errors={errors} submitCount={submits} loadData={{ lastRun: 'Yesterday at noon' }} lang="en" />
      <Button type="submit" variant="primary">
        Save settings
      </Button>
    </form>
  );
}

function OverlayDemo() {
  const toast = useToast();
  const popoverAnchor = useRef<HTMLButtonElement>(null);
  const [popover, setPopover] = useState(false);
  const [modal, setModal] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="kit-row">
      <MenuButton
        label="Row actions"
        items={[
          { id: 'edit', label: 'Edit', href: '/edit/1' },
          { id: 'dup', label: 'Duplicate' },
          { id: 'compact', label: 'Compact rows', checked: true },
          MENU_SEPARATOR,
          { id: 'trash', label: 'Move to trash', danger: true },
        ]}
      />
      <Button ref={popoverAnchor} aria-expanded={popover} onClick={() => setPopover(true)}>
        Filters
      </Button>
      <Popover open={popover} onClose={() => setPopover(false)} anchor={popoverAnchor} label="Filters">
        <Field label="Month">
          <Select options={[{ value: '2026-12', label: 'December 2026' }]} placeholder="All months" value="" onChange={() => undefined} />
        </Field>
      </Popover>
      <Button onClick={() => setModal(true)}>Open dialog</Button>
      <Modal open={modal} onClose={() => setModal(false)} title="Edit link" footer={<Button onClick={() => setModal(false)}>Done</Button>}>
        <Field label="Link text">
          <TextInput defaultValue="Read more" />
        </Field>
        <MenuButton label="More" items={[{ id: 'a', label: 'Copy link' }]} />
      </Modal>
      <Button variant="danger" onClick={() => setConfirm(true)}>
        Delete
      </Button>
      <ConfirmDialog open={confirm} title="Delete 3 items?" confirmLabel="Delete permanently" danger onConfirm={() => setConfirm(false)} onCancel={() => setConfirm(false)}>
        This cannot be undone.
      </ConfirmDialog>
      <Button onClick={() => toast.show({ message: 'Post saved.', level: 'success', timeoutMs: null })}>Show a toast</Button>
      <Tooltip content="Saved 2 minutes ago">
        <Button>Status</Button>
      </Tooltip>
    </div>
  );
}

function ListDemo() {
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<ListSort>({ key: 'title', dir: 'asc' });
  const [search, setSearch] = useState('');
  const [view, setView] = useState('all');
  const [last, setLast] = useState<string>('');
  return (
    <>
      <ListTable<Row>
        caption="Posts"
        columns={[
          { key: 'title', label: 'Title', sortable: true, primary: true },
          { key: 'author', label: 'Author' },
          { key: 'status', label: 'Status', render: (row) => <StatusChip tone={row.status === 'Draft' ? 'neutral' : 'success'}>{row.status}</StatusChip> },
        ]}
        rows={ROWS}
        total={45}
        page={page}
        perPage={20}
        onPage={setPage}
        sort={sort}
        onSort={setSort}
        search={search}
        onSearch={setSearch}
        views={[
          { id: 'all', label: 'All', count: 45 },
          { id: 'draft', label: 'Drafts', count: 3 },
        ]}
        view={view}
        onView={setView}
        filters={<Select aria-label="Filter by month" options={[{ value: '2026-12', label: 'December 2026' }]} placeholder="All dates" value="" onChange={() => undefined} />}
        bulkActions={[
          { id: 'trash', label: 'Move to trash' },
          { id: 'delete', label: 'Delete permanently', danger: true },
        ]}
        onBulk={(action: string, ids: RowId[]) => setLast(`${action}: ${ids.join(', ')}`)}
        rowActions={(row) => [
          { id: 'edit', label: 'Edit', href: `/edit/${row.id}` },
          { id: 'trash', label: 'Trash', danger: true, onSelect: () => setLast(`trash: ${row.id}`) },
        ]}
      />
      <p>{last}</p>
      <ListTable<Row> caption="Empty list" columns={[{ key: 'title', label: 'Title' }]} rows={[]} total={0} page={1} perPage={20} onPage={() => undefined} emptyText="No posts match." />
    </>
  );
}

export function KitDemo() {
  const [toggle, setToggle] = useState(true);
  const [radio, setRadio] = useState('a');
  const [checks, setChecks] = useState<string[]>(['a']);
  const [num, setNum] = useState<number | null>(12);
  const [range, setRange] = useState<number | null>(40);
  const [color, setColor] = useState('primary');
  const [icon, setIcon] = useState('image');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(2);
  return (
    <main className="kit">
      <h1>UI kit</h1>

      <section aria-labelledby="kit-controls">
        <h2 id="kit-controls">Controls</h2>
        <div className="kit-row">
          <Button variant="primary">Primary</Button>
          <Button>Secondary</Button>
          <Button variant="tertiary">Tertiary</Button>
          <Button variant="danger">Danger</Button>
          <Button busy>Saving</Button>
          <IconButton icon={Link} label="Copy link" />
        </div>
        <Field label="Site title" help="Shown in the browser tab." required>
          <TextInput defaultValue="Demo Bakery" />
        </Field>
        <Field label="Tagline" error="Keep it under 80 characters.">
          <TextInput defaultValue="Fresh bread every morning, baked by hand in the old stone oven near the harbour" />
        </Field>
        <Field label="Description">
          <TextArea defaultValue="A small bakery." />
        </Field>
        <Field label="Week starts on">
          <Select options={[{ value: '1', label: 'Monday' }, { value: '0', label: 'Sunday' }]} defaultValue="1" />
        </Field>
        <Toggle label="Allow comments" checked={toggle} onChange={setToggle} />
        <RadioGroup legend="Front page shows" value={radio} onChange={setRadio} options={[{ value: 'a', label: 'Latest posts' }, { value: 'b', label: 'A static page' }]} />
        <CheckboxGroup legend="Show on" value={checks} onChange={setChecks} options={[{ value: 'a', label: 'Posts' }, { value: 'b', label: 'Pages' }]} />
        <Field label="Width">
          <NumberInput value={num} onChange={setNum} unit="px" min={0} />
        </Field>
        <RangeControl label="Gap" value={range} onChange={setRange} min={0} max={100} unit="px" help="Space between columns." />
        <ColorPicker
          legend="Background"
          value={color}
          onChange={setColor}
          palette={[
            { slug: 'primary', name: 'Primary', color: '#1d4ed8' },
            { slug: 'contrast', name: 'Contrast', color: '#111827' },
          ]}
        />
        <IconPicker legend="Icon" value={icon} onChange={setIcon} />
        <Field label="Find a fruit">
          <Combobox
            loadOptions={async (q) =>
              ['Apple', 'Banana', 'Cherry'].filter((f) => f.toLowerCase().includes(q.toLowerCase())).map((f) => ({ value: f, label: f }))
            }
            onSelect={() => undefined}
          />
        </Field>
        <SearchBox label="Search posts" value={search} onChange={setSearch} />
      </section>

      <section aria-labelledby="kit-structure">
        <h2 id="kit-structure">Structure</h2>
        <Tabs
          label="Settings"
          tabs={[
            { id: 'general', label: 'General', content: <p>General settings.</p> },
            { id: 'advanced', label: 'Advanced', content: <p>Advanced settings.</p> },
          ]}
        />
        <Toolbar label="Formatting">
          <IconButton icon={Bold} label="Bold" aria-pressed />
          <IconButton icon={Italic} label="Italic" aria-pressed={false} />
          <ToolbarSeparator />
          <Button size="small">Link</Button>
        </Toolbar>
        <Panel title="Block settings" headingLevel={3}>
          <PanelBody title="Color" headingLevel={4}>
            <p>Color controls.</p>
          </PanelBody>
          <PanelBody title="Spacing" headingLevel={4} initialOpen={false}>
            <p>Spacing controls.</p>
          </PanelBody>
        </Panel>
        <Notice level="info" title="Heads up">
          The site is in maintenance mode.
        </Notice>
        <Notice level="success">Settings saved.</Notice>
        <Notice level="warning">The backup is a week old.</Notice>
        <Notice level="error" onDismiss={() => undefined}>
          The update failed.
        </Notice>
        <div className="kit-row">
          <Spinner />
          <StatusChip>Draft</StatusChip>
          <StatusChip tone="info">Scheduled</StatusChip>
          <StatusChip tone="success">Published</StatusChip>
          <StatusChip tone="warning">Pending</StatusChip>
          <StatusChip tone="error">Failed</StatusChip>
        </div>
        <EmptyState title="No posts yet" icon={Inbox} headingLevel={3} action={<Button variant="primary">Add a post</Button>}>
          Posts you write show here.
        </EmptyState>
        <Pagination page={page} perPage={20} total={95} onPage={setPage} label="Demo pages" />
      </section>

      <section aria-labelledby="kit-overlays">
        <h2 id="kit-overlays">Menus and dialogs</h2>
        <OverlayDemo />
      </section>

      <section aria-labelledby="kit-list">
        <h2 id="kit-list">List table</h2>
        <ListDemo />
      </section>

      <section aria-labelledby="kit-form">
        <h2 id="kit-form">Schema form</h2>
        <SchemaFormDemo />
      </section>
    </main>
  );
}
