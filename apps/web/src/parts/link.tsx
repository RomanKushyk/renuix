import type { ComponentProps } from 'react';

const LINK =
  'target rounded-[5px] text-left font-strong text-ink underline decoration-[1.5px] underline-offset-[5px] outline-offset-4 outline-accent press-motion hover:decoration-2 focus-visible:outline-2 active:opacity-88';

export const Link = (props: Omit<ComponentProps<'a'>, 'className'>) => (
  <a {...props} className={LINK} />
);

/** What looks like a link and acts in place, such as Undo or Try again. */
export const LinkButton = (props: Omit<ComponentProps<'button'>, 'className'>) => (
  <button type="button" {...props} className={LINK} />
);
