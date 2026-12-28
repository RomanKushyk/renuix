import { Check, ChevronDown, Rows3 } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { ListButton } from './button';
import { Icon } from './icon';
import { MENU, MENU_ROW } from './menu';

/** How a list is grouped: the button says what is in use [Supplies and rooms, The grouping]. */
export function Grouping<Value extends string>({
  value,
  options,
  onChange,
  'data-show': show,
}: {
  value: Value;
  options: readonly { readonly value: Value; readonly label: string }[];
  onChange: (value: Value) => void;
  'data-show'?: 'hover' | 'active' | 'focus-visible';
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <ListButton
          icon={<Icon of={Rows3} size={16} className="max-wide:hidden" />}
          label={options.find((option) => option.value === value)!.label}
          after={<Icon of={ChevronDown} size={16} />}
          data-show={show}
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={16}
          className={`${MENU} max-h-(--radix-dropdown-menu-content-available-height) max-w-(--radix-dropdown-menu-content-available-width) min-w-[min(13rem,var(--radix-dropdown-menu-content-available-width))]`}
        >
          <DropdownMenu.RadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
            {options.map(({ value, label }) => (
              <DropdownMenu.RadioItem key={value} value={value} className={MENU_ROW}>
                {label}
                <DropdownMenu.ItemIndicator>
                  <Icon of={Check} size={16} />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
