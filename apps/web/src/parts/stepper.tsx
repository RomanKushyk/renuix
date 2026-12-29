import { Minus, Plus } from 'lucide-react';
import { type ComponentProps, useState } from 'react';
import { useT } from '../i18n/use-t';
import { IconButton } from './button';
import { Field } from './field';

/** A number that is mostly changed by one, such as the spares. Empty is not counted, which is not
 *  none [Forms and organising, The item form]. */
export function Stepper({
  value,
  onChange,
  ...field
}: Omit<ComponentProps<typeof Field>, 'value' | 'onChange' | 'inside' | 'targets'> & {
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const [said, setSaid] = useState('');
  const step = (by: number) => {
    const typed = value.trim();
    const next = Number(typed) + by;
    if (!/^\d*$/.test(typed) || next < 0 || !Number.isSafeInteger(next)) return;
    onChange(String(next));
    setSaid(String(next));
  };
  return (
    <Field
      {...field}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      onChange={({ target }) => onChange(target.value)}
      targets={2}
      inside={
        <>
          <IconButton icon={Minus} label={t.oneFewer} onClick={() => step(-1)} />
          <IconButton icon={Plus} label={t.oneMore} onClick={() => step(1)} />
          <span role="status" className="sr-only">
            {said}
          </span>
        </>
      }
    />
  );
}
