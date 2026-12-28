import type { LucideIcon } from 'lucide-react';
import { CONTROL, type Native, native } from './button';
import { Icon } from './icon';

/** Add or Edit on a title's line: from 768 a secondary button, below it the icon alone, named by the
 *  same words [Supplies and rooms, Add]. */
export function TitleAction({
  icon,
  label,
  ...rest
}: Omit<Native, 'aria-label'> & { icon: LucideIcon; label: string }) {
  return (
    <button
      {...native(rest)}
      aria-label={label}
      className={`${CONTROL} min-h-[44px] min-w-[44px] gap-8 rounded-[11px] text-row text-ink hover:bg-ink/8 wide:bg-ink/13 wide:px-12 wide:py-8 wide:hover:bg-ink/18`}
    >
      <Icon of={icon} size={18} className="wide:hidden" />
      <Icon of={icon} size={16} className="max-wide:hidden" />
      <span className="whitespace-nowrap max-wide:hidden">{label}</span>
    </button>
  );
}
