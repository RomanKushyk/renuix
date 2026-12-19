import type { ComponentProps } from 'react';

export function Link(props: Omit<ComponentProps<'a'>, 'className'>) {
  return (
    <a
      {...props}
      className="target rounded-[5px] font-strong text-ink underline decoration-[1.5px] underline-offset-[5px] outline-offset-4 outline-accent press-motion hover:decoration-2 focus-visible:outline-2 active:opacity-88"
    />
  );
}
