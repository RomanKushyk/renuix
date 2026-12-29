import { formatItemPath } from '@renuix/core';
import { colors, radius, text } from '@renuix/theme';
import { useT } from './i18n/use-t';
import { SpecimenCard } from './specimen-card';
import { SpecimenForms } from './specimen-forms';
import { SpecimenLists } from './specimen-lists';
import { SpecimenParts } from './specimen-parts';
import { SpecimenSheets } from './specimen-sheets';

type Colour = keyof typeof colors.light;
type Role = keyof typeof text;

// Tailwind finds a class only where it is written whole.
const fills: Record<Colour, string> = {
  page: 'bg-page',
  card: 'bg-card',
  panel: 'bg-panel',
  hairline: 'bg-hairline',
  ink: 'bg-ink',
  muted: 'bg-muted',
  accent: 'bg-accent',
  onAccent: 'bg-on-accent',
  okBar: 'bg-ok-bar',
  dueSoon: 'bg-due-soon',
  overdue: 'bg-overdue',
  success: 'bg-success',
  error: 'bg-error',
  edge: 'bg-edge',
  floating: 'bg-floating',
  scrim: 'bg-scrim',
};
const types: Record<Role, string> = {
  // eslint-disable-next-line no-restricted-syntax -- a class, not a text
  title: 'text-title',
  head: 'text-head',
  row: 'text-row',
  body: 'text-body',
  small: 'text-small',
  label: 'text-label',
  kpi: 'font-data text-kpi',
  big: 'font-data text-big',
};
const keys = <Key extends string>(map: Record<Key, unknown>) => Object.keys(map) as Key[];

const SWATCH = 48;

/** What the theme draws, until the first real screen (#18) takes its place. */
export function Specimen() {
  const t = useT();
  const samples: Record<Role, string> = {
    ...t.specimen.roles,
    small: formatItemPath(t.specimen.path),
    kpi: '12',
    big: '93%',
  };

  return (
    <main className="mx-auto flex max-w-widest flex-col gap-32 p-16">
      <h1 className="text-title">{t.name}</h1>

      <SpecimenParts />
      <SpecimenLists />
      <SpecimenCard />
      <SpecimenForms />
      <SpecimenSheets />

      <section className="flex flex-col gap-12">
        <h2 className="text-small text-muted">{t.specimen.palette}</h2>
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-12 wide:grid-cols-4 docked:grid-cols-8">
          {keys(fills).map((name) => (
            <li key={name}>
              <div
                className={`h-48 border border-hairline ${fills[name]}`}
                style={{ borderRadius: Math.round(SWATCH * radius.objectRatio) }}
              />
              <p className="mt-8 text-small font-medium">{t.specimen.colours[name]}</p>
              <p className="font-data text-small break-words text-muted">
                <span className="dark:hidden">{colors.light[name]}</span>
                <span className="hidden dark:inline">{colors.dark[name]}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-12">
        <h2 className="text-small text-muted">{t.specimen.type}</h2>
        <ul className="flex flex-col gap-12">
          {keys(types).map((role) => (
            <li key={role} className="flex flex-wrap items-baseline gap-x-24">
              <span className={`grow ${types[role]}`}>{samples[role]}</span>
              <span className="flex gap-24 font-data text-small text-muted">
                {(['narrow', 'wide'] as const).map((density) => (
                  <span
                    key={density}
                  >{`${text[role][density].size}/${text[role][density].line}`}</span>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="font-data text-body">{t.specimen.data}</p>
      </section>
    </main>
  );
}
