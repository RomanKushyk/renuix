import { Check } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Icon } from './icon';

/** A checkbox and its words, with a figure such as a factor at the right. The whole line is the target
 *  [Item card, Forms and organising]. */
export const CheckRow = ({
  label,
  after,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'className'> & { label: ReactNode; after?: string }) => (
  <label className="flex min-h-[44px] items-start gap-12 py-12 text-body">
    <span className="relative flex h-(--text-body--line-height) shrink-0 items-center">
      <input
        {...input}
        type="checkbox"
        className="peer size-[1.25rem] appearance-none rounded-[5px] border border-edge bg-page outline-offset-2 outline-accent press-motion checked:border-accent checked:bg-accent focus-visible:outline-2"
      />
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-on-accent opacity-0 peer-checked:opacity-100">
        <Icon of={Check} size={14} />
      </span>
    </span>
    {/* The figure goes under the words once they would have less than a word's room beside it. */}
    <span className="flex min-w-0 grow flex-wrap gap-x-12">
      <span className="min-w-0 grow basis-[4.5em] wrap-anywhere">{label}</span>{' '}
      {after && <span className="ml-auto font-data whitespace-nowrap text-muted">{after}</span>}
    </span>
  </label>
);
