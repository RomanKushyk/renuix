import type { ReactNode } from 'react';
import { useT } from '../i18n/use-t';

/** What every screen begins with. Focus goes to the title when the screen changes (src/app.tsx). */
export function Screen({ name, children }: { name: string; children?: ReactNode }) {
  const t = useT();
  return (
    <>
      <title>{`${name} · ${t.name}`}</title>
      <h1
        tabIndex={-1}
        className="mb-16 w-fit rounded-[5px] text-title wrap-anywhere outline-offset-2 outline-accent focus-visible:outline-2"
      >
        {name}
      </h1>
      {children}
    </>
  );
}
