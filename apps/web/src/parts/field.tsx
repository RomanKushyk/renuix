import { CircleAlert } from 'lucide-react';
import { type ComponentProps, type ReactNode, useId } from 'react';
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

/** The wider border takes its extra px from the padding, so the text stays where it was. */
export const edgeOf = (error: string | undefined) =>
  error ? 'border-2 border-error px-[15px]' : 'border border-edge px-16';

export interface Said {
  /** What to do, such as "Enter a name". */
  error?: string;
  /** What the field is about, said whether or not it is wrong. */
  hint?: string;
}

/** The ids of what stands under a field, for the control it describes. */
export const describedBy = (id: string, { error, hint }: Said) =>
  [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;

/** What stands under a field: the mistake, then the hint. */
export const Under = ({ id, error, hint }: Said & { id: string }) => (
  <>
    {error && (
      <p id={`${id}-error`} className="flex items-start gap-8 text-small font-strong text-error">
        <span className="flex h-(--text-small--line-height) items-center">
          <Icon of={CircleAlert} size={16} />
        </span>
        <span className="min-w-0 wrap-anywhere">{error}</span>
      </p>
    )}
    {hint && (
      <p id={`${id}-hint`} className="text-small wrap-anywhere text-muted">
        {hint}
      </p>
    )}
  </>
);

/** Room for what is inside the edge, by how many targets of 44 it holds. */
const ROOM = { 1: 'pr-48', 2: 'pr-[92px]' };

export function Field({
  label,
  error,
  hint,
  on = 'card',
  inside,
  targets = 1,
  ...input
}: Omit<ComponentProps<'input'>, 'id' | 'className' | 'placeholder'> &
  Said & {
    label: string;
    on?: On;
    /** What stands inside the right edge, such as the button of a calendar. */
    inside?: ReactNode;
    targets?: keyof typeof ROOM;
  }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-8">
      <label htmlFor={id} className="text-small text-muted">
        {label}
      </label>
      <div className="relative">
        <input
          {...input}
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(id, { error, hint })}
          className={`${INPUT} ${edgeOf(error)} ${FILLS[on]} ${inside ? ROOM[targets] : ''}`}
        />
        {inside && <div className="absolute inset-y-0 right-[2px] flex items-center">{inside}</div>}
      </div>
      <Under id={id} error={error} hint={hint} />
    </div>
  );
}
