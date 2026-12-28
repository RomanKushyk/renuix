import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Icon } from './icon';

/** A row of a card that leads to a screen, such as Settings [Navigation and Home, Home]. */
export function NavRow({
  icon,
  label,
  value,
  ...link
}: Omit<ComponentProps<'a'>, 'className' | 'children'> & {
  icon?: LucideIcon;
  label: string;
  /** What is set there. It drops under the label where the two do not fit. */
  value?: string;
}) {
  return (
    <li>
      <a
        {...link}
        className="flex min-h-48 items-center gap-8 rounded-[12px] p-12 text-body font-medium text-ink -outline-offset-5 outline-accent press-motion hover:bg-ink/4 focus-visible:outline-2 active:scale-97 active:opacity-88 motion-reduce:active:scale-none"
      >
        {icon && <Icon of={icon} size={18} />}
        <span className="flex min-w-0 grow flex-wrap justify-between gap-x-12 wrap-anywhere">
          <span>{label}</span> {value && <span className="font-[400] text-muted">{value}</span>}
        </span>
        {/* It does not grow, so the word fits beside it at 200%. */}
        <Icon of={ChevronRight} size={18} grows={false} className="text-muted" />
      </a>
    </li>
  );
}
