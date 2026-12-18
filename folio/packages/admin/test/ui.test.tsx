import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../src/ui/Button';
import { ErrorSummary } from '../src/ui/ErrorSummary';
import { Field } from '../src/ui/Field';
import { IconButton } from '../src/ui/IconButton';
import { ListTable } from '../src/ui/ListTable';
import { AnnouncerProvider, LiveRegion, useAnnounce } from '../src/ui/LiveRegion';
import { Modal } from '../src/ui/Modal';
import { Notice } from '../src/ui/Notice';
import { SchemaForm } from '../src/ui/SchemaForm';
import { TextInput } from '../src/ui/TextInput';

afterEach(cleanup);

describe('Field and TextInput', () => {
  it('link the label, the help and the error to the input', () => {
    render(
      <Field id="site-title" label="Site title" help="Shown in the browser tab." error="Enter a title." required>
        <TextInput />
      </Field>,
    );
    const input = screen.getByLabelText(/Site title/);
    expect(input.id).toBe('site-title');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('site-title-error site-title-help');
    expect(document.getElementById('site-title-error')?.textContent).toBe('Enter a title.');
    expect(input.hasAttribute('required')).toBe(true);
  });

  it('leaves aria-invalid and aria-describedby out when there is nothing to say', () => {
    render(
      <Field label="Tagline">
        <TextInput />
      </Field>,
    );
    const input = screen.getByLabelText('Tagline');
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    expect(input.hasAttribute('aria-describedby')).toBe(false);
  });
});

describe('ErrorSummary', () => {
  it('takes focus and links each error to its field', () => {
    render(
      <>
        <ErrorSummary errors={[{ fieldId: 'email', message: 'Enter an email address.' }]} submitCount={1} />
        <input id="email" aria-label="Email" />
      </>,
    );
    const summary = screen.getByRole('heading', { name: 'There is 1 problem with this form' }).closest('[tabindex]');
    expect(document.activeElement).toBe(summary);
    fireEvent.click(screen.getByRole('link', { name: 'Enter an email address.' }));
    expect(document.activeElement).toBe(screen.getByLabelText('Email'));
  });
});

describe('Button and IconButton', () => {
  it('defaults to type button and ignores clicks while busy', () => {
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.getAttribute('type')).toBe('button');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button onClick={onClick} busy>
        Save
      </Button>,
    );
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('gives an icon button its label and hides the icon', () => {
    render(<IconButton icon={X} label="Close" />);
    const button = screen.getByRole('button', { name: 'Close' });
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Notice', () => {
  it('says its level in text, not only in colour', () => {
    render(<Notice level="warning">Disk almost full.</Notice>);
    expect(screen.getByText('Warning:', { exact: false }).className).toBe('fo-visually-hidden');
  });

  it('has a dismiss button when it can be dismissed', () => {
    const onDismiss = vi.fn();
    render(
      <Notice level="success" onDismiss={onDismiss}>
        Saved.
      </Notice>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss this notice' }));
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe('LiveRegion', () => {
  function Speaker() {
    const announce = useAnnounce();
    return (
      <>
        <button type="button" onClick={() => announce('Saved')}>
          polite
        </button>
        <button type="button" onClick={() => announce('Could not save', 'assertive')}>
          assertive
        </button>
      </>
    );
  }

  it('has one polite and one assertive region and fills the right one', async () => {
    render(
      <AnnouncerProvider>
        <Speaker />
        <LiveRegion />
      </AnnouncerProvider>,
    );
    const polite = screen.getByRole('status');
    const assertive = screen.getByRole('alert');
    expect(polite.getAttribute('aria-live')).toBe('polite');
    expect(assertive.getAttribute('aria-live')).toBe('assertive');
    fireEvent.click(screen.getByRole('button', { name: 'polite' }));
    await waitFor(() => expect(polite.textContent).toBe('Saved'));
    fireEvent.click(screen.getByRole('button', { name: 'assertive' }));
    await waitFor(() => expect(assertive.textContent).toBe('Could not save'));
    expect(polite.textContent).toBe('Saved');
  });
});

describe('Modal', () => {
  function Harness({ onClose = () => undefined }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    const cancel = useRef<HTMLButtonElement>(null);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Delete
        </button>
        <Modal
          open={open}
          title="Delete this page?"
          initialFocus={cancel}
          onClose={() => {
            onClose();
            setOpen(false);
          }}
          footer={
            <>
              <button type="button" ref={cancel} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button type="button">Delete page</button>
            </>
          }
        >
          <p>It moves to the trash.</p>
        </Modal>
      </>
    );
  }

  it('is a labelled modal dialog that takes focus', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this page?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('keeps Tab inside the dialog', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const close = screen.getByRole('button', { name: 'Close dialog' });
    const last = screen.getByRole('button', { name: 'Delete page' });
    last.focus();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('closes on Escape and gives focus back to the opener', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Delete' });
    opener.focus();
    fireEvent.click(opener);
    act(() => {
      fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('P1 stubs', () => {
  it('SchemaForm and ListTable name the phase that builds them', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<SchemaForm fields={{}} values={{}} onChange={() => undefined} />)).toThrow(
      'not implemented until P1',
    );
    expect(() =>
      render(<ListTable caption="Posts" columns={[]} rows={[]} total={0} page={1} perPage={20} onPage={() => undefined} />),
    ).toThrow('not implemented until P1');
    error.mockRestore();
  });
});
