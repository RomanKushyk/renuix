import type { ReactNode } from 'react';
import { useT } from '../i18n/use-t';

/** What every screen begins with. Focus goes to the title when the screen changes (src/app.tsx). */
export function Screen({
  name,
  within,
  above,
  lead,
  of,
  actions,
  children,
}: {
  name: string;
  /** The browser's own title, where it says more than the name. */
  within?: string;
  /** The way up, over the title [Supplies and rooms, A room; A level]. */
  above?: ReactNode;
  /** A sentence under the title, on a screen outside the shell. */
  lead?: ReactNode;
  /** Whose screen it is, on a line under the title [Navigation and Home, Home]. */
  of?: string;
  /** Edit and Add, on the first line of the title [Supplies and rooms, Add]. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const title = (
    <h1
      tabIndex={-1}
      className={`${lead || of ? 'mb-4' : 'mb-16'} w-fit rounded-[5px] text-title wrap-anywhere outline-offset-2 outline-accent focus-visible:outline-2`}
    >
      {name}
    </h1>
  );
  return (
    <>
      <title>{`${within ?? name} · ${t.name}`}</title>
      {above}
      {/* One box with and without them, or the title is drawn anew and loses the focus. */}
      <div className={actions ? 'flex items-start justify-between gap-12' : undefined}>
        {title}
        {actions && (
          // As tall as that line, so the taller buttons on it do not push the page down.
          <div className="flex h-(--text-title--line-height) shrink-0 items-center max-wide:-mr-12 wide:gap-8">
            {actions}
          </div>
        )}
      </div>
      {of && <p className="mb-16 text-small wrap-anywhere text-muted">{of}</p>}
      {lead && <p className="mb-24 text-body text-muted">{lead}</p>}
      {children}
    </>
  );
}
