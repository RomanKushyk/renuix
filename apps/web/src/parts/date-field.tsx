import { CalendarDays } from 'lucide-react';
import { type ComponentProps, useRef } from 'react';
import { date, today } from '../format';
import { useT } from '../i18n/use-t';
import { typedDate } from '../typed';
import { IconButton } from './button';
import { Field } from './field';

/** Safari on an iPhone has the method too, and it does nothing there (WebKit bug 261703). It alone
 *  knows this property, so it is told by that. */
const opensCalendar = () =>
  'showPicker' in HTMLInputElement.prototype && !CSS.supports('-webkit-touch-callout', 'none');

/** Typed as dd.MM.yyyy in both languages, which the browser's own field cannot promise; its calendar is
 *  borrowed from one that is out of sight [Item card, The form of a replacement]. */
export function DateField({
  value,
  onChange,
  ...field
}: Omit<ComponentProps<typeof Field>, 'value' | 'onChange' | 'inside' | 'targets'> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const calendar = useRef<HTMLInputElement>(null);
  return (
    <Field
      {...field}
      autoComplete="off"
      value={value}
      onChange={({ target }) => onChange(target.value)}
      inside={
        opensCalendar() && (
          <>
            <input
              ref={calendar}
              type="date"
              aria-hidden="true"
              tabIndex={-1}
              value={typedDate.safeParse(value).data ?? ''}
              max={today()}
              // Cleared in the calendar, it is empty.
              onChange={({ target }) => onChange(target.value && date(target.value))}
              className="pointer-events-none absolute right-0 bottom-0 h-px w-px opacity-0"
            />
            <IconButton
              icon={CalendarDays}
              label={t.openCalendar}
              onClick={() => calendar.current?.showPicker()}
            />
          </>
        )
      }
    />
  );
}
