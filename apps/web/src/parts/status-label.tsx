import type { Wear, WearStatus } from '@renuix/core';
import { CircleCheck, CircleDashed, Clock, type LucideIcon, TriangleAlert } from 'lucide-react';
import { useT } from '../i18n/use-t';
import { Icon } from './icon';

const LOOKS: Record<WearStatus, { icon: LucideIcon; colour: string }> = {
  noData: { icon: CircleDashed, colour: 'text-muted' },
  ok: { icon: CircleCheck, colour: 'text-muted' },
  dueSoon: { icon: Clock, colour: 'text-due-soon' },
  overdue: { icon: TriangleAlert, colour: 'text-overdue' },
};

/** `days` says how late an overdue part is, as the item itself does: a finger has no hover. */
export function StatusLabel({ wear, days = false }: { wear: Wear; days?: boolean }) {
  const t = useT();
  const { icon, colour } = LOOKS[wear.status];
  return (
    <span className={`inline-flex items-center gap-8 text-small font-strong ${colour}`}>
      <Icon of={icon} size={14} />
      {days && wear.overdueBy !== undefined
        ? t.wear.overdueBy(wear.overdueBy)
        : t.wear.status[wear.status]}
    </span>
  );
}
