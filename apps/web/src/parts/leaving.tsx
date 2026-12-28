import { type ReactNode, useEffect, useEffectEvent, useRef } from 'react';

/** Closes up over what is in it, which nobody can press meanwhile [Supplies and rooms, After
 *  Replaced]. */
export function Leaving({
  as: Tag = 'div',
  onGone,
  children,
}: {
  as?: 'div' | 'li';
  onGone: () => void;
  children: ReactNode;
}) {
  const leaving = useRef<HTMLDivElement & HTMLLIElement>(null);
  const gone = useEffectEvent(onGone);
  useEffect(() => {
    let isHere = true;
    // Its own animations say when: with reduced motion there is one, and it is shorter. jsdom has none.
    const playing = leaving.current?.getAnimations?.() ?? [];
    void Promise.allSettled(playing.map(({ finished }) => finished)).then(() => isHere && gone());
    return () => {
      isHere = false;
    };
  }, []);
  return (
    <Tag ref={leaving} inert aria-hidden className="close-up">
      <div className="min-h-0 overflow-hidden">{children}</div>
    </Tag>
  );
}
