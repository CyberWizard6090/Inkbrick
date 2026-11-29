import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Select } from '../src/ui/Select';

const OPTIONS = [
  { value: 'plain', label: 'Plain text' },
  { value: 'python', label: 'Python' },
  { value: 'php', label: 'PHP' },
  { value: 'rust', label: 'Rust' },
];

function Harness({ onChange }: { onChange?: (value: string) => void }) {
  const [value, setValue] = useState('python');

  return (
    <Select
      value={value}
      options={OPTIONS}
      label="Language"
      part="language"
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

const trigger = () => screen.getByRole('button');
const listbox = () => screen.queryByRole('listbox');
const active = () => listbox()?.querySelector('[data-active]')?.textContent;

describe('Select', () => {
  it('names the button by purpose and value; opens on click with the current option active', () => {
    render(<Harness />);

    expect(trigger().getAttribute('aria-label')).toBe('Language: Python');
    expect(trigger().getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger());

    expect(listbox()).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(active()).toBe('Python');
    expect(listbox()!.querySelector('[aria-selected="true"]')!.textContent).toBe('Python');
  });

  it('moves with arrows, Home and End and chooses with Enter; the choice goes to onChange', () => {
    const onChange = vi.fn();

    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });

    const list = listbox()!;

    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(active()).toBe('PHP');
    fireEvent.keyDown(list, { key: 'End' });
    expect(active()).toBe('Rust');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    expect(active()).toBe('Rust');
    fireEvent.keyDown(list, { key: 'Home' });
    expect(active()).toBe('Plain text');
    fireEvent.keyDown(list, { key: 'ArrowUp' });
    expect(active()).toBe('Plain text');
    fireEvent.keyDown(list, { key: 'End' });
    fireEvent.keyDown(list, { key: 'Enter' });

    expect(onChange).toHaveBeenCalledWith('rust');
    expect(listbox()).toBeNull();
    expect(document.activeElement).toBe(trigger());
    expect(trigger().getAttribute('aria-label')).toBe('Language: Rust');
  });

  it('a letter jumps to the next option starting with it, round the list', () => {
    render(<Harness />);
    fireEvent.click(trigger());

    const list = listbox()!;

    fireEvent.keyDown(list, { key: 'p' });
    expect(active()).toBe('PHP');
    fireEvent.keyDown(list, { key: 'p' });
    expect(active()).toBe('Plain text');
    fireEvent.keyDown(list, { key: 'z' });
    expect(active()).toBe('Plain text');
    fireEvent.keyDown(list, { key: 'r', ctrlKey: true });
    expect(active()).toBe('Plain text');
  });

  it('choosing the same value does not call onChange; Escape and Tab close', () => {
    const onChange = vi.fn();

    render(<Harness onChange={onChange} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(listbox()!, { key: ' ' });
    expect(onChange).not.toHaveBeenCalled();
    expect(listbox()).toBeNull();

    fireEvent.click(trigger());
    fireEvent.keyDown(listbox()!, { key: 'Escape' });
    expect(listbox()).toBeNull();
    expect(document.activeElement).toBe(trigger());

    fireEvent.click(trigger());
    fireEvent.keyDown(listbox()!, { key: 'Tab' });
    expect(listbox()).toBeNull();
  });

  it('a click on an option chooses it; pointer over an option makes it active', () => {
    const onChange = vi.fn();

    render(<Harness onChange={onChange} />);
    fireEvent.click(trigger());

    const options = screen.getAllByRole('option');

    fireEvent.pointerMove(options[3]);
    expect(active()).toBe('Rust');
    fireEvent.click(options[0]);
    expect(onChange).toHaveBeenCalledWith('plain');
  });

  it('closes on a pointer down outside, on scrolling the page and on resize; a second click closes too', () => {
    render(<Harness />);

    fireEvent.click(trigger());
    fireEvent.pointerDown(document.body);
    expect(listbox()).toBeNull();

    fireEvent.click(trigger());
    fireEvent.scroll(document);
    expect(listbox()).toBeNull();

    fireEvent.click(trigger());
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(listbox()).toBeNull();

    fireEvent.click(trigger());
    fireEvent.click(trigger());
    expect(listbox()).toBeNull();
  });

  it('opens upwards when there is no room below the button', () => {
    render(<Harness />);

    const rect = (top: number, height: number) =>
      ({
        top,
        bottom: top + height,
        left: 10,
        right: 110,
        width: 100,
        height,
        x: 10,
        y: top,
      }) as DOMRect;

    vi.spyOn(trigger(), 'getBoundingClientRect').mockReturnValue(rect(window.innerHeight - 30, 24));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.getAttribute('role') === 'listbox'
        ? rect(0, 200)
        : rect(window.innerHeight - 30, 24);
    });

    fireEvent.click(trigger());

    expect(listbox()!.getAttribute('data-side')).toBe('top');
    vi.restoreAllMocks();
  });

  it('a disabled select does not open', () => {
    render(
      <Select
        value="a"
        options={[{ value: 'a', label: 'A' }]}
        label="L"
        part="p"
        disabled
        onChange={() => {}}
      />,
    );

    fireEvent.click(trigger());
    expect(listbox()).toBeNull();
  });
});
