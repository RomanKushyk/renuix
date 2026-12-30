import { useMemo } from 'react';
import { currencies, currencyIn } from '../currencies';
import { useLanguage, useT } from '../i18n/use-t';
import type { On } from './field';
import { SearchField } from './search-field';

export function CurrencyField({
  value,
  onChange,
  on,
  readOnly,
  hint,
}: {
  value: string;
  onChange: (code: string) => void;
  on?: On;
  readOnly?: boolean;
  hint?: string;
}) {
  const { currency: t } = useT();
  const language = useLanguage();
  const rows = useMemo(
    () =>
      currencies(language).map(({ name, code, label }) => ({
        id: code,
        words: [name, code],
        label,
      })),
    [language],
  );
  return (
    <SearchField
      label={t.label}
      find={t.find}
      value={value}
      shown={currencyIn(language, value).label}
      rows={rows}
      onChange={onChange}
      draw={({ id, label }) => (
        <>
          <span className="min-w-0 grow wrap-anywhere">{label}</span>
          <span className="font-data text-small text-muted">{id}</span>
        </>
      )}
      none={t.none}
      hint={hint}
      // The card in the middle of the window would jump.
      over={on === 'outside'}
      on={on}
      readOnly={readOnly}
    />
  );
}
