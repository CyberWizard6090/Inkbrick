import * as Popover from '@radix-ui/react-popover';
export function Choice({
  id,
  label,
  value,
  items,
  onChange,
  compact,
  disabled,
  onOpenChange,
}: {
  id: string;
  label: string;
  value: string;
  items: readonly { value: string; label: string; font?: string }[];
  onChange: (value: string) => void;
  compact?: boolean;
  disabled?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Popover.Root onOpenChange={onOpenChange}>
      <Popover.Trigger
        type="button"
        className={compact ? 'sandbox-choice compact-choice' : 'sandbox-choice'}
        data-testid={id}
        title={label}
        aria-label={label}
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
      >
        {!compact && <span>{items.find((i) => i.value === value)?.label ?? label}</span>}
        <span aria-hidden="true">⌄</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          data-inkbrick-ui="choice"
          className="spacing-presets"
          aria-label={label}
          sideOffset={5}
          collisionPadding={8}
          onOpenAutoFocus={(e) => {
            const panel = e.target as HTMLElement;
            const selected = panel.querySelector<HTMLElement>('[aria-pressed=true]');
            if (selected) {
              e.preventDefault();
              selected.focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            if (onOpenChange) e.preventDefault();
          }}
          onKeyDown={(e) => {
            const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
            if (!keys.includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'));
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
            buttons[
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? buttons.length - 1
                  : (i + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length
            ]?.focus();
          }}
        >
          {items.map((item) => (
            <Popover.Close
              type="button"
              key={item.value}
              data-value={item.value}
              aria-pressed={item.value === value}
              style={{ fontFamily: item.font }}
              onClick={() => onChange(item.value)}
            >
              {item.label}
            </Popover.Close>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
