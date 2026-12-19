import type { Wear, WearStatus } from '@renuix/core';
import { date, percent } from '../format';
import { useLanguage, useT } from '../i18n/use-t';

const COLOURS: Record<WearStatus, string> = {
  noData: '',
  ok: 'bg-ok-bar',
  dueSoon: 'bg-due-soon',
  overdue: 'bg-overdue',
};

/**
 * Past 100% the bar is the whole time in use, and the gap stands at the due day. The percentage is
 * always printed beside it, by whoever draws it: the OK bar is faint against its track [Brand].
 */
export function WearBar({ wear, large = false }: { wear: Wear; large?: boolean }) {
  const t = useT();
  const language = useLanguage();
  const { share, dueOn, overdueBy } = wear;
  // An empty bar would look like a part replaced today.
  if (share === undefined || dueOn === undefined) return null;

  const printed = percent(language, share);
  const filled = Math.min(Math.max(share, 0), 1) * 100;
  const late = overdueBy !== undefined;
  return (
    <div
      role="meter"
      aria-label={t.wear.name}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(filled)}
      aria-valuetext={
        late ? t.wear.wornOver(printed, overdueBy) : t.wear.worn(printed, date(dueOn))
      }
      className={`flex ${large ? 'h-8' : 'h-[6px]'} ${late ? 'gap-[2px]' : 'rounded-wear-bar bg-hairline'}`}
    >
      {/* The same piece in every state, so it moves to its new value when an overdue part is replaced. */}
      <div
        className={`rounded-wear-bar transition-[flex-basis] duration-wear-bar ease-enter ${late ? 'min-w-4' : ''} ${COLOURS[wear.status]}`}
        style={{ flexBasis: `${late ? 100 / share : filled}%` }}
      />
      {late && <div className={`min-w-4 grow rounded-wear-bar ${COLOURS.overdue}`} />}
    </div>
  );
}
