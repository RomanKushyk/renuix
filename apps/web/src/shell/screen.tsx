import type { ReactNode } from 'react';
import { useT } from '../i18n/use-t';

/** What every screen begins with. Focus goes to the title when the screen changes (src/app.tsx). */
export function Screen({
  name,
  above,
  lead,
  actions,
  children,
}: {
  name: string;
  /** The way up, over the title [Supplies and rooms, A room; A level]. */
  above?: ReactNode;
  /** A sentence under the title, on a screen outside the shell. */
  lead?: ReactNode;
  /** Edit and Add, on the first line of the title [Supplies and rooms, Add]. */
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  const title = (
    <h1
      tabIndex={-1}
      className={`${lead ? 'mb-4' : 'mb-16'} w-fit rounded-[5px] text-title wrap-anywhere outline-offset-2 outline-accent focus-visible:outline-2`}
    >
      {name}
    </h1>
  );
  return (
    <>
      <title>{`${name} · ${t.name}`}</title>
      {above}
      {actions ? (
        <div className="flex items-start justify-between gap-12">
          {title}
          {/* As tall as that line, so the taller buttons on it do not push the page down. */}
          <div className="flex h-(--text-title--line-height) shrink-0 items-center max-wide:-mr-12 wide:gap-8">
            {actions}
          </div>
        </div>
      ) : (
        title
      )}
      {lead && <p className="mb-24 text-body text-muted">{lead}</p>}
      {children}
    </>
  );
}
