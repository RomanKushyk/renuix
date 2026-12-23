import type { ReactNode } from 'react';
import { useT } from '../i18n/use-t';

/** What every screen begins with. Focus goes to the title when the screen changes (src/app.tsx). */
export function Screen({
  name,
  lead,
  children,
}: {
  name: string;
  /** A sentence under the title, on a screen outside the shell. */
  lead?: ReactNode;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <title>{`${name} · ${t.name}`}</title>
      <h1
        tabIndex={-1}
        className={`${lead ? 'mb-4' : 'mb-16'} w-fit rounded-[5px] text-title wrap-anywhere outline-offset-2 outline-accent focus-visible:outline-2`}
      >
        {name}
      </h1>
      {lead && <p className="mb-24 text-body text-muted">{lead}</p>}
      {children}
    </>
  );
}
