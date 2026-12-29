import type { ItemPath } from '@renuix/core';
import { ChevronDown, ChevronRight, ChevronUp, CornerDownRight, CornerLeftUp } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/use-t';
import { Icon } from './icon';

/** In a row: words that wrap between two levels, not inside one that fits on a line. */
export const PathText = ({ path }: { path: ItemPath }) => (
  <span className="flex flex-[1_1_8rem] flex-wrap gap-x-4">
    {path.map((level, i) => (
      <span key={i} className="inline-flex max-w-full items-center gap-4 wrap-anywhere">
        {level} {i < path.length - 1 && <Icon of={ChevronRight} size={12} />}
      </span>
    ))}
  </span>
);

const STEP =
  'target inline-flex min-w-16 items-center gap-8 rounded-[5px] text-left wrap-anywhere outline-offset-2 outline-accent press-motion focus-visible:outline-2 active:opacity-88';

/** A line of its own height for each control, so a wrapped one's target covers no other. */
const LINE = 'flex min-h-[44px] max-w-full items-center';

/** A link to one level of the path. */
export const PathStep = (props: Omit<ComponentProps<'a'>, 'className'>) => (
  <a {...props} className={`${STEP} text-muted hover:text-ink`} />
);

/** The button that opens every level in place. */
export function AllLevels({
  levels,
  open,
  ...rest
}: { levels: number; open: boolean } & Omit<ComponentProps<'button'>, 'className' | 'children'>) {
  const t = useT();
  return (
    <button
      type="button"
      {...rest}
      aria-expanded={open}
      className={`${STEP} font-strong text-ink underline-offset-[5px] hover:underline`}
    >
      {t.path.all(levels)}
      <Icon of={open ? ChevronUp : ChevronDown} size={16} />
    </button>
  );
}

export interface Level {
  readonly name: string;
  readonly href: string;
}

/** In an item and over a level: every level a link, or the parent and "All 5 levels" when a line
 *  cannot hold them. */
export function Path<Of extends Level>({
  levels,
  under,
  step = ({ href }, children) => <PathStep href={href}>{children}</PathStep>,
}: {
  levels: readonly Of[];
  /** Where the levels open when the line itself is pinned: they are content, and scroll. */
  under?: HTMLElement | null;
  /** Draws the link to a level: the app's own go through the router, or each would load the page. */
  step?: (level: Of, children: ReactNode) => ReactNode;
}) {
  const t = useT();
  const id = useId();
  const nav = useRef<HTMLElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  const short = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(true);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const width = (node: Element) => node.getBoundingClientRect().width;
    const parts = [nav.current!, whole.current!, short.current!];
    const measure = () => {
      const [room, all, parent] = parts.map(width) as [number, number, number];
      // Two levels that would take two lines shortened as well are shown as they are.
      setFits(all <= room || levels.length === 1 || (levels.length === 2 && parent > room));
    };
    const observer = new ResizeObserver(measure);
    parts.forEach((part) => observer.observe(part));
    measure();
    return () => observer.disconnect();
  }, [levels.length]);

  const parent = levels.at(-1)!;
  const opened = open && (
    <ol id={id} className="fade-part text-small">
      {levels.map((level, i) => (
        <li key={level.href} className={LINE} style={{ paddingLeft: i * 16 }}>
          {step(
            level,
            <>
              {i > 0 && <Icon of={CornerDownRight} size={16} />}
              {level.name}
            </>,
          )}
        </li>
      ))}
    </ol>
  );
  return (
    <nav ref={nav} aria-label={t.path.name} className="relative text-small">
      {/* Both one-line forms, out of sight, for their widths alone. */}
      <span
        aria-hidden
        className="pointer-events-none invisible absolute inset-x-0 h-0 overflow-hidden"
      >
        <span ref={whole} className="flex w-max gap-8">
          {levels.map(({ name }, i) => (
            <span key={i} className="flex gap-8">
              {name}
              {i < levels.length - 1 && <Icon of={ChevronRight} size={12} />}
            </span>
          ))}
        </span>
        <span ref={short} className="flex w-max gap-12">
          <span className="flex gap-8">
            <Icon of={CornerLeftUp} size={16} />
            {parent.name}
          </span>
          <span className="flex gap-8 font-strong">
            {t.path.all(levels.length)}
            <Icon of={ChevronDown} size={16} />
          </span>
        </span>
      </span>

      {fits ? (
        <ol className="flex flex-wrap gap-x-8">
          {levels.map((level, i) => (
            <li key={level.href} className={`${LINE} gap-8`}>
              {step(level, level.name)}
              {i < levels.length - 1 && <Icon of={ChevronRight} size={12} className="text-muted" />}
            </li>
          ))}
        </ol>
      ) : (
        <>
          <div className="flex flex-wrap justify-between gap-x-12">
            <span className={LINE}>
              {step(
                parent,
                <>
                  <Icon of={CornerLeftUp} size={16} />
                  {parent.name}
                </>,
              )}
            </span>
            <span className={LINE}>
              <AllLevels
                levels={levels.length}
                open={open}
                aria-controls={open ? id : undefined}
                onClick={() => setOpen(!open)}
              />
            </span>
          </div>
          {under ? createPortal(opened, under) : opened}
        </>
      )}
    </nav>
  );
}
