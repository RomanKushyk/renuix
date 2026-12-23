import { CircleAlert } from 'lucide-react';
import { type ComponentProps, useId } from 'react';
import { Icon } from './icon';

/** Its fill is the ground it does not lie on: page on a card or a sheet, card on the page. Outside the
 *  shell the page becomes a card at 768. */
export const FILLS = {
  card: 'bg-page hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-page))]',
  page: 'bg-card hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))]',
  outside:
    'bg-card hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))] wide:bg-page wide:hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-page))]',
};

export type On = keyof typeof FILLS;

/** Text typed on a touch screen is 16 at any width, or Safari on an iPhone zooms the page. */
export const INPUT =
  'min-h-48 w-full rounded-[12px] text-body pointer-coarse:text-[1rem] text-ink outline-offset-2 outline-accent press-motion focus-visible:outline-2';

export function Field({
  label,
  error,
  on = 'card',
  ...input
}: Omit<ComponentProps<'input'>, 'id' | 'className' | 'placeholder'> & {
  label: string;
  /** What to do, such as "Enter a name". */
  error?: string;
  on?: On;
}) {
  const id = useId();
  // The wider border takes its extra px from the padding, so the text stays where it was.
  const edge = error ? 'border-2 border-error px-[15px]' : 'border border-edge px-16';
  return (
    <div className="flex flex-col gap-8">
      <label htmlFor={id} className="text-small text-muted">
        {label}
      </label>
      <input
        {...input}
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${INPUT} ${edge} ${FILLS[on]}`}
      />
      {error && (
        <p id={`${id}-error`} className="flex items-center gap-8 text-small font-strong text-error">
          <Icon of={CircleAlert} size={16} />
          {error}
        </p>
      )}
    </div>
  );
}
