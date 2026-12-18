import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckboxGroup, RadioGroup } from '../../src/ui/ChoiceGroup';
import { ColorPicker } from '../../src/ui/ColorPicker';
import { Field, FieldSet } from '../../src/ui/Field';
import { IconPicker } from '../../src/ui/IconPicker';
import { NumberInput } from '../../src/ui/NumberInput';
import { RangeControl } from '../../src/ui/RangeControl';
import { Select } from '../../src/ui/Select';
import { TextArea } from '../../src/ui/TextArea';
import { Toggle } from '../../src/ui/Toggle';

afterEach(cleanup);

function Stateful<T>({ initial, children }: { initial: T; children(value: T, set: (v: T) => void): ReactNode }) {
  const [value, setValue] = useState(initial);
  return <>{children(value, setValue)}</>;
}

describe('Toggle', () => {
  it('is a labelled switch that reports on and off', () => {
    const onChange = vi.fn();
    render(<Toggle label="Allow comments" checked={false} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Allow comments' });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe('Select and TextArea inside a Field', () => {
  it('take the Field id, description and error', () => {
    render(
      <>
        <Field id="order" label="Order" help="How lists are sorted." error="Choose an order.">
          <Select placeholder="Choose..." value="" onChange={() => undefined} options={[{ value: 'asc', label: 'Oldest first' }]} />
        </Field>
        <Field id="notes" label="Notes" required>
          <TextArea value="" onChange={() => undefined} />
        </Field>
      </>,
    );
    const select = screen.getByLabelText('Order');
    expect(select.id).toBe('order');
    expect(select.getAttribute('aria-invalid')).toBe('true');
    expect(select.getAttribute('aria-describedby')).toBe('order-error order-help');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose...', 'Oldest first']);
    const notes = screen.getByLabelText(/Notes/);
    expect(notes.tagName).toBe('TEXTAREA');
    // The star is hidden from screen readers; the word is said, apart from the label text.
    expect(screen.getByRole('textbox', { name: 'Notes required' })).toBe(notes);
    expect(notes.hasAttribute('required')).toBe(true);
  });
});

describe('FieldSet, RadioGroup and CheckboxGroup', () => {
  it('group radios under a legend with required and error state', () => {
    const onChange = vi.fn();
    render(
      <RadioGroup
        legend="Front page shows"
        required
        error="Choose one."
        id="front"
        value="posts"
        onChange={onChange}
        options={[
          { value: 'posts', label: 'Latest posts' },
          { value: 'page', label: 'A static page' },
        ]}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: /Front page shows/ });
    expect(group.getAttribute('aria-required')).toBe('true');
    expect(group.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('radio', { name: 'Latest posts' }).id).toBe('front');
    fireEvent.click(screen.getByRole('radio', { name: 'A static page' }));
    expect(onChange).toHaveBeenCalledWith('page');
  });

  it('keep option order in checkbox values and keep values the options do not list', () => {
    render(
      <Stateful initial={['b', 'legacy']}>
        {(value, set) => (
          <>
            <CheckboxGroup
              legend="Show on"
              value={value}
              onChange={set}
              options={[
                { value: 'a', label: 'Posts' },
                { value: 'b', label: 'Pages' },
              ]}
            />
            <output data-testid="value">{value.join(',')}</output>
          </>
        )}
      </Stateful>,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Posts' }));
    expect(screen.getByTestId('value').textContent).toBe('a,b,legacy');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pages' }));
    expect(screen.getByTestId('value').textContent).toBe('a,legacy');
  });

  it('links help and error to the fieldset', () => {
    render(
      <FieldSet legend="Address" help="Where we send letters." error="Fill in the city." id="addr">
        <input aria-label="City" />
      </FieldSet>,
    );
    const group = screen.getByRole('group', { name: 'Address' });
    expect(group.getAttribute('aria-describedby')).toBe('addr-error addr-help');
  });
});

describe('NumberInput and RangeControl', () => {
  it('keeps half-typed text, gives null when empty and steps with the arrow keys within min and max', () => {
    const changes: (number | null)[] = [];
    render(
      <Stateful initial={5 as number | null}>
        {(value, set) => (
          <NumberInput
            aria-label="Width"
            unit="px"
            min={0}
            max={10}
            step={2}
            value={value}
            onChange={(next) => {
              changes.push(next);
              set(next);
            }}
          />
        )}
      </Stateful>,
    );
    const input = screen.getByRole('textbox', { name: 'Width' }) as HTMLInputElement;
    expect(input.getAttribute('aria-describedby')).toBe(screen.getByText('px').id);
    fireEvent.change(input, { target: { value: '1.' } });
    expect(input.value).toBe('1.');
    expect(changes.at(-1)).toBe(1);
    fireEvent.change(input, { target: { value: '' } });
    expect(changes.at(-1)).toBeNull();
    fireEvent.change(input, { target: { value: '9' } });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    expect(changes.at(-1)).toBe(10);
    fireEvent.keyDown(input, { key: 'ArrowDown', shiftKey: true });
    expect(changes.at(-1)).toBe(0);
  });

  it('gives the slider and the number field one label and a value text with the unit', () => {
    render(
      <Stateful initial={40 as number | null}>
        {(value, set) => <RangeControl label="Gap" min={0} max={100} unit="px" value={value} onChange={set} />}
      </Stateful>,
    );
    const slider = screen.getByRole('slider', { name: 'Gap' });
    expect(slider.getAttribute('aria-valuetext')).toBe('40 px');
    fireEvent.change(slider, { target: { value: '60' } });
    expect((screen.getByRole('textbox', { name: 'Gap' }) as HTMLInputElement).value).toBe('60');
  });
});

describe('ColorPicker', () => {
  const palette = [
    { slug: 'primary', name: 'Primary', color: '#1d4ed8' },
    { slug: 'accent', name: 'Accent', color: 'url(javascript:alert(1))' },
  ];

  it('offers palette colors as named radio buttons and a hex field', () => {
    render(
      <Stateful initial="">
        {(value, set) => (
          <>
            <ColorPicker legend="Background" palette={palette} value={value} onChange={set} />
            <output data-testid="value">{value}</output>
          </>
        )}
      </Stateful>,
    );
    expect(screen.getByText('Chosen: none')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Primary' }));
    expect(screen.getByTestId('value').textContent).toBe('primary');
    expect(screen.getByText('Chosen: Primary')).toBeTruthy();
    const hex = screen.getByRole('textbox', { name: 'Custom color' });
    fireEvent.change(hex, { target: { value: '#12' } });
    expect(hex.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByTestId('value').textContent).toBe('primary');
    fireEvent.change(hex, { target: { value: '#AABBCC' } });
    expect(screen.getByTestId('value').textContent).toBe('#aabbcc');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByTestId('value').textContent).toBe('');
  });

  it('draws no swatch color for a value that is not a plain color', () => {
    render(<ColorPicker legend="Text" palette={palette} value="" onChange={() => undefined} />);
    const swatch = screen.getByRole('radio', { name: 'Accent' }).nextElementSibling as HTMLElement;
    expect(swatch.style.background).toBe('');
  });
});

describe('IconPicker', () => {
  it('lists icons as named radio buttons with a filter that keeps the chosen one', () => {
    render(
      <Stateful initial="image">
        {(value, set) => <IconPicker legend="Icon" value={value} onChange={set} />}
      </Stateful>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Icon' })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Image' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter icons' }), { target: { value: 'file' } });
    expect(screen.getByRole('radio', { name: 'File text' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Image' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Quote' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'File text' }));
    expect((screen.getByRole('radio', { name: 'File text' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'No icon' }));
    expect((screen.getByRole('radio', { name: 'No icon' }) as HTMLInputElement).checked).toBe(true);
  });
});
