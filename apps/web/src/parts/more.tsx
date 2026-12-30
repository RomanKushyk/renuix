import { ChevronDown, ChevronUp } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import { type ReactNode, createContext, useContext, useEffect, useState } from 'react';
import { useT } from '../i18n/use-t';
import { Icon } from './icon';

/** Held by the form: what is in a dialog is forgotten when it closes, and the form may be given back as
 *  it was. */
export const MoreIsOpen = createContext<readonly [boolean, (open: boolean) => void] | undefined>(
  undefined,
);

/** The rest of a form, folded away. A mistake in it holds it open, or it could not be seen
 *  [Forms and organising, The item form]. */
export function More({
  hasMistake = false,
  children,
}: {
  hasMistake?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const own = useState(false);
  const [isOpen, setOpen] = useContext(MoreIsOpen) ?? own;
  const open = isOpen || hasMistake;
  // Corrected, the field that is typed in does not fold away.
  useEffect(() => {
    if (hasMistake) setOpen(true);
  }, [hasMistake, setOpen]);
  return (
    <Collapsible.Root open={open} onOpenChange={(next) => setOpen(next || hasMistake)}>
      <Collapsible.Trigger className="target inline-flex items-center gap-8 rounded-[5px] text-left text-body font-strong outline-offset-2 outline-accent press-motion hover:underline hover:underline-offset-[5px] focus-visible:outline-2 active:opacity-88">
        {t.more}
        <Icon of={open ? ChevronUp : ChevronDown} size={16} />
      </Collapsible.Trigger>
      <Collapsible.Content
        className="unfold"
        // A mistake has its focus before there is any height to scroll to.
        onAnimationEnd={({ target, currentTarget }) => {
          // What is in it has animations of its own.
          if (target !== currentTarget) return;
          const { activeElement } = document;
          if (currentTarget.contains(activeElement))
            activeElement!.scrollIntoView({ block: 'center' });
        }}
      >
        {/* What unfolds is cut at its edge, so the outline of a field in it needs room. */}
        <div className="-mx-8 -mb-8 px-8 pb-8">
          <div className="mt-20 flex flex-col gap-16">{children}</div>
        </div>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
