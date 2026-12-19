import type { ComponentProps } from 'react';
import { useLanguage } from '../i18n/use-t';

/** A figure and the list it counts. `overdue` turns it red from 1 up. */
export function Counter({
  count,
  caption,
  overdue = false,
  ...link
}: Omit<ComponentProps<'a'>, 'className' | 'children'> & {
  count: number;
  caption: string;
  overdue?: boolean;
}) {
  const figure = new Intl.NumberFormat(useLanguage()).format(count);
  return (
    <a
      {...link}
      aria-label={`${caption}, ${figure}`}
      className="flex grow flex-col gap-4 rounded-card border border-hairline bg-card p-12 outline-offset-2 outline-accent press-motion hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))] focus-visible:outline-2 active:scale-97 active:opacity-88 motion-reduce:active:scale-none"
    >
      <span className={`font-data text-kpi ${overdue && count > 0 ? 'text-overdue' : 'text-ink'}`}>
        {figure}
      </span>
      <span className="text-label text-muted">{caption}</span>
    </a>
  );
}
