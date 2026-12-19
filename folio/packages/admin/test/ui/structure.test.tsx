import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Bold, Inbox, Italic } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../../src/ui/Button';
import { EmptyState } from '../../src/ui/EmptyState';
import { IconButton } from '../../src/ui/IconButton';
import { AnnouncerProvider, LiveRegion } from '../../src/ui/LiveRegion';
import { Pagination, pageCount } from '../../src/ui/Pagination';
import { Panel, PanelBody } from '../../src/ui/Panel';
import { SearchBox } from '../../src/ui/SearchBox';
import { Spinner } from '../../src/ui/Spinner';
import { StatusChip } from '../../src/ui/StatusChip';
import { Tabs } from '../../src/ui/Tabs';
import { ToastArea, ToastProvider, useToast } from '../../src/ui/Toast';
import { Toolbar, ToolbarSeparator, focusToolbar } from '../../src/ui/Toolbar';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const TABS = [
  { id: 'general', label: 'General', content: <p>General settings</p> },
  { id: 'advanced', label: 'Advanced', content: <p>Advanced settings</p> },
  { id: 'off', label: 'Beta', content: <p>Beta</p>, disabled: true },
  { id: 'help', label: 'Help', content: <p>Help text</p> },
];

describe('Tabs', () => {
  it('has one tab stop, labeled panels and arrow keys that skip disabled tabs', () => {
    render(<Tabs label="Settings" tabs={TABS} />);
    const tab = (name: string) => screen.getByRole('tab', { name });
    expect(screen.getByRole('tablist', { name: 'Settings' })).toBeTruthy();
    expect(tab('General').tabIndex).toBe(0);
    expect(tab('Advanced').tabIndex).toBe(-1);
    expect(screen.getByRole('tabpanel', { name: 'General' }).textContent).toBe('General settings');
    expect(tab('Advanced').hasAttribute('aria-controls')).toBe(false);
    fireEvent.keyDown(tab('General'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('Advanced'));
    expect(tab('Advanced').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(tab('Advanced'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('Help'));
    fireEvent.keyDown(tab('Help'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('General'));
    fireEvent.keyDown(tab('General'), { key: 'End' });
    expect(screen.getByRole('tabpanel', { name: 'Help' }).textContent).toBe('Help text');
  });

  it('waits for a click in manual activation and keeps panels mounted when asked', () => {
    const onSelect = vi.fn();
    render(<Tabs label="Settings" tabs={TABS} activation="manual" keepMounted onSelect={onSelect} />);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'General' }), { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getAllByRole('tabpanel', { hidden: true })).toHaveLength(4);
    fireEvent.click(screen.getByRole('tab', { name: 'Advanced' }));
    expect(onSelect).toHaveBeenCalledWith('advanced');
  });
});

describe('Toolbar', () => {
  it('gives one tab stop and moves with the arrow keys, Home and End', () => {
    render(
      <Toolbar label="Formatting">
        <IconButton icon={Bold} label="Bold" aria-pressed />
        <IconButton icon={Italic} label="Italic" />
        <ToolbarSeparator />
        <Button>Link</Button>
      </Toolbar>,
    );
    const button = (name: string) => screen.getByRole('button', { name });
    expect(screen.getByRole('toolbar', { name: 'Formatting' }).getAttribute('aria-orientation')).toBe('horizontal');
    expect(button('Bold').tabIndex).toBe(0);
    expect(button('Italic').tabIndex).toBe(-1);
    button('Bold').focus();
    fireEvent.keyDown(button('Bold'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(button('Italic'));
    expect(button('Italic').tabIndex).toBe(0);
    expect(button('Bold').tabIndex).toBe(-1);
    fireEvent.keyDown(button('Italic'), { key: 'End' });
    expect(document.activeElement).toBe(button('Link'));
    fireEvent.keyDown(button('Link'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(button('Bold'));
    fireEvent.keyDown(button('Bold'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(button('Link'));
  });

  it('leaves the Tab order with tabStop false, and focusToolbar enters at the control used last', () => {
    render(
      <Toolbar label="Block tools" tabStop={false}>
        <IconButton icon={Bold} label="Bold" />
        <IconButton icon={Italic} label="Italic" />
      </Toolbar>,
    );
    const toolbar = screen.getByRole('toolbar', { name: 'Block tools' });
    const bold = screen.getByRole('button', { name: 'Bold' });
    const italic = screen.getByRole('button', { name: 'Italic' });
    expect([bold.tabIndex, italic.tabIndex]).toEqual([-1, -1]);
    expect(focusToolbar(toolbar)).toBe(true);
    expect(document.activeElement).toBe(bold);
    fireEvent.keyDown(bold, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(italic);
    expect([bold.tabIndex, italic.tabIndex]).toEqual([-1, -1]);
    bold.blur();
    italic.blur();
    expect(focusToolbar(toolbar)).toBe(true);
    expect(document.activeElement).toBe(italic);
    expect(focusToolbar(toolbar, 'first')).toBe(true);
    expect(document.activeElement).toBe(bold);
    expect(focusToolbar(null)).toBe(false);
  });

  it('follows the reading direction in right-to-left text', () => {
    render(
      <div dir="rtl">
        <Toolbar label="Formatting">
          <IconButton icon={Bold} label="Bold" />
          <IconButton icon={Italic} label="Italic" />
        </Toolbar>
      </div>,
    );
    const bold = screen.getByRole('button', { name: 'Bold' });
    bold.focus();
    fireEvent.keyDown(bold, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Italic' }));
  });
});

describe('Panel and PanelBody', () => {
  it('collapses a section with a button inside a heading', () => {
    render(
      <Panel title="Block settings">
        <PanelBody title="Color">Color controls</PanelBody>
        <PanelBody title="Spacing" initialOpen={false}>
          Spacing controls
        </PanelBody>
      </Panel>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Block settings' })).toBeTruthy();
    const spacing = screen.getByRole('button', { name: 'Spacing' });
    expect(spacing.closest('h3')).toBeTruthy();
    expect(spacing.getAttribute('aria-expanded')).toBe('false');
    const region = document.getElementById(spacing.getAttribute('aria-controls') ?? '') as HTMLElement;
    expect(region.hidden).toBe(true);
    fireEvent.click(spacing);
    expect(spacing.getAttribute('aria-expanded')).toBe('true');
    expect(region.hidden).toBe(false);
  });
});

describe('Spinner, EmptyState and StatusChip', () => {
  it('name the spinner, show the empty state with its action and print the chip text', () => {
    render(
      <>
        <Spinner />
        <Spinner label="Saving" />
        <EmptyState title="No posts yet" icon={Inbox} action={<Button>Add a post</Button>}>
          Posts you write show here.
        </EmptyState>
        <StatusChip tone="warning">Scheduled</StatusChip>
      </>,
    );
    expect(screen.getByRole('img', { name: 'Loading' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Saving' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'No posts yet' })).toBeTruthy();
    expect(screen.getByText('Posts you write show here.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a post' })).toBeTruthy();
    expect(screen.getByText('Scheduled')).toBeTruthy();
  });
});

describe('Pagination', () => {
  it('counts pages and items and moves between pages', () => {
    expect(pageCount(0, 20)).toBe(1);
    expect(pageCount(41, 20)).toBe(3);
    const onPage = vi.fn();
    render(<Pagination page={2} perPage={20} total={41} onPage={onPage} />);
    expect(screen.getByRole('navigation', { name: 'Pagination' })).toBeTruthy();
    expect(screen.getByText('41 items')).toBeTruthy();
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(onPage).toHaveBeenLastCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'First page' }));
    expect(onPage).toHaveBeenLastCalledWith(1);
    const input = screen.getByRole('textbox', { name: 'Current page' });
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onPage).toHaveBeenLastCalledWith(3);
  });

  it('disables the buttons that lead nowhere and hides them on a single page', () => {
    const { rerender } = render(<Pagination page={1} perPage={20} total={41} onPage={() => undefined} />);
    expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<Pagination page={1} perPage={20} total={1} onPage={() => undefined} />);
    expect(screen.getByText('1 item')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  });
});

describe('SearchBox', () => {
  it('waits for typing to stop, searches at once on Enter and clears', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    function Demo() {
      const [value, setValue] = useState('');
      return (
        <SearchBox
          label="Search posts"
          value={value}
          delayMs={300}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
      );
    }
    render(<Demo />);
    expect(screen.getByRole('search')).toBeTruthy();
    const input = screen.getByRole('searchbox', { name: 'Search posts' });
    fireEvent.change(input, { target: { value: 'gar' } });
    fireEvent.change(input, { target: { value: 'garden' } });
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('garden');
    fireEvent.change(input, { target: { value: 'garden tools ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('garden tools');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});

describe('Toast', () => {
  function Shell({ children }: { children: ReactNode }) {
    return (
      <AnnouncerProvider>
        <ToastProvider>
          {children}
          <ToastArea />
          <LiveRegion />
        </ToastProvider>
      </AnnouncerProvider>
    );
  }

  function Trigger({ onUndo }: { onUndo?: () => void }) {
    const toast = useToast();
    return (
      <>
        <Button onClick={() => toast.show('Post saved.')}>Save</Button>
        <Button onClick={() => toast.show({ message: 'Could not save.', level: 'error' })}>Fail</Button>
        <Button onClick={() => toast.show({ message: 'Moved to trash.', action: { label: 'Undo', onClick: () => onUndo?.() } })}>
          Trash
        </Button>
      </>
    );
  }

  it('shows a toast in the labeled area, announces it and removes it after the timeout', () => {
    vi.useFakeTimers();
    render(
      <Shell>
        <Trigger />
      </Shell>,
    );
    const area = screen.getByRole('region', { name: 'Notifications' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(area.textContent).toContain('Post saved.');
    act(() => vi.advanceTimersByTime(100));
    expect(document.querySelector('[aria-live="polite"]')?.textContent).toContain('Post saved.');
    act(() => vi.advanceTimersByTime(6000));
    expect(area.textContent).not.toContain('Post saved.');
  });

  it('keeps errors and toasts with an action until they are dismissed, and runs the action', () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    render(
      <Shell>
        <Trigger onUndo={onUndo} />
      </Shell>,
    );
    const area = screen.getByRole('region', { name: 'Notifications' });
    fireEvent.click(screen.getByRole('button', { name: 'Fail' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trash' }));
    act(() => vi.advanceTimersByTime(20000));
    expect(area.textContent).toContain('Could not save.');
    expect(area.textContent).toContain('Moved to trash.');
    expect(document.querySelector('[aria-live="assertive"]')?.textContent).toContain('Could not save.');
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(area.textContent).not.toContain('Moved to trash.');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(area.textContent).not.toContain('Could not save.');
  });
});
