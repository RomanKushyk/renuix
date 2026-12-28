import { Check, ChevronDown } from 'lucide-react';
import { Select as Radix } from 'radix-ui';
import { useId } from 'react';
import { FILLS, INPUT, type On } from './field';
import { Icon } from './icon';
import { MENU, MENU_ROW } from './menu';

/** Radix closes the list as the press begins, and the click that ends it would open the list again on
 *  a phone, or press what is under it. So that click goes nowhere, unless a new press or key comes. */
function dropClick() {
  const waiting = new AbortController();
  const options = { capture: true, once: true, signal: waiting.signal };
  document.addEventListener(
    'click',
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      waiting.abort();
    },
    options,
  );
  for (const next of ['pointerdown', 'keydown'])
    document.addEventListener(next, () => waiting.abort(), options);
}

/** One of a list, in a form: closed it is a field, open a menu. To Radix an empty value is nothing
 *  chosen, so "All rooms" has a value of its own. */
export function Select<Value extends string>({
  label,
  value,
  options,
  onChange,
  on = 'card',
  'data-show': show,
}: {
  label: string;
  value: Value;
  options: readonly { readonly value: Value; readonly label: string }[];
  onChange: (value: Value) => void;
  on?: On;
  'data-show'?: 'hover' | 'focus-visible';
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-8">
      <label htmlFor={id} className="w-fit text-small text-muted">
        {label}
      </label>
      <Radix.Root value={value} onValueChange={(next) => onChange(next as Value)}>
        <Radix.Trigger
          id={id}
          data-show={show}
          className={`flex items-center justify-between gap-12 border border-edge px-16 py-8 text-left ${INPUT} ${FILLS[on]}`}
        >
          <span className="min-w-0 wrap-anywhere">
            <Radix.Value />
          </span>
          <Icon of={ChevronDown} size={18} />
        </Radix.Trigger>
        <Radix.Portal>
          <Radix.Content
            position="popper"
            sideOffset={4}
            onPointerDownOutside={dropClick}
            collisionPadding={16}
            className={`${MENU} max-h-(--radix-select-content-available-height) w-(--radix-select-trigger-width)`}
          >
            {/* Radix hides the bar of what scrolls here. */}
            <Radix.Viewport className="[scrollbar-width:thin]!">
              {options.map(({ value, label }) => (
                <Radix.Item key={value} value={value} className={MENU_ROW}>
                  <Radix.ItemText>{label}</Radix.ItemText>
                  <Radix.ItemIndicator>
                    <Icon of={Check} size={16} />
                  </Radix.ItemIndicator>
                </Radix.Item>
              ))}
            </Radix.Viewport>
          </Radix.Content>
        </Radix.Portal>
      </Radix.Root>
    </div>
  );
}
