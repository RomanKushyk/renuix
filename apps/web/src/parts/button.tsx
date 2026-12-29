import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Icon } from './icon';

export type Native = Omit<ComponentProps<'button'>, 'children' | 'className' | 'disabled'>;

export const CONTROL =
  'relative inline-flex items-center justify-center outline-offset-2 outline-accent focus-visible:outline-2 press-motion active:scale-97 active:opacity-88 motion-reduce:active:scale-none';

const VARIANTS = {
  filled:
    'bg-accent text-on-accent hover:bg-[color-mix(in_srgb,var(--color-accent)_88%,var(--color-on-accent))]',
  secondary: 'bg-ink/13 text-ink hover:bg-ink/18',
  plain: 'text-ink hover:bg-ink/8',
};

/** Busy, it keeps its name and its focus, and a press does nothing, a form's submit included. */
export const native = ({
  busy,
  onClick,
  type = 'button',
  ...rest
}: Native & { busy?: boolean }) => ({
  ...rest,
  type,
  'aria-busy': busy || undefined,
  onClick: busy ? (event: { preventDefault(): void }) => event.preventDefault() : onClick,
});

const LOOK = `${CONTROL} min-h-48 gap-8 rounded-[12px] px-20 py-8 text-row`;

/** A secondary button that leads to another screen, and so is a link. */
export const ButtonLink = ({
  label,
  ...rest
}: Omit<ComponentProps<'a'>, 'className' | 'children'> & { label: string }) => (
  <a {...rest} className={`${LOOK} ${VARIANTS.secondary}`}>
    {label}
  </a>
);

/** There is no disabled look: pressed too early, a button's form says what is missing. */
export function Button({
  variant = 'filled',
  icon,
  label,
  ...rest
}: Native & {
  variant?: keyof typeof VARIANTS;
  icon?: LucideIcon;
  label: string;
  busy?: boolean;
}) {
  const { busy } = rest;
  return (
    <button {...native(rest)} className={`${LOOK} ${VARIANTS[variant]}`}>
      {icon && <Icon of={busy ? LoaderCircle : icon} size={18} className={busy ? 'spinner' : ''} />}
      {/* With no icon the spinner takes the label's place, which still holds the width and the name. */}
      <span className={busy && !icon ? 'opacity-0' : ''}>{label}</span>
      {busy && !icon && <Icon of={LoaderCircle} size={18} className="absolute spinner" />}
    </button>
  );
}

/** One of those over a list, 44 tall with a line at its edge: the filters and the grouping
 *  [Item card, The History tab]. */
export function ListButton({
  icon,
  label,
  after,
  ...rest
}: Native & { icon: ReactNode; label: string; after?: ReactNode }) {
  return (
    <button
      {...native(rest)}
      className={`${CONTROL} min-h-[44px] max-w-full gap-8 rounded-[11px] border border-edge bg-card px-12 py-8 text-left text-body text-ink hover:bg-[color-mix(in_srgb,var(--color-ink)_4%,var(--color-card))]`}
    >
      {icon}
      <span className="min-w-0 wrap-anywhere">{label}</span>
      {after}
    </button>
  );
}

/** An icon alone, such as Close. */
export function IconButton({
  icon,
  label,
  ...rest
}: Native & { icon: LucideIcon; label: string; busy?: boolean }) {
  const { busy } = rest;
  return (
    <button
      {...native(rest)}
      aria-label={label}
      className={`${CONTROL} min-h-[44px] min-w-[44px] rounded-[11px] ${VARIANTS.plain}`}
    >
      <Icon of={busy ? LoaderCircle : icon} size={18} className={busy ? 'spinner' : ''} />
    </button>
  );
}
