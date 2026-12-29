import { type Consumable, type Replacement, wear } from '@renuix/core';
import { Check, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { percent, sums } from './format';
import { useLanguage, useT } from './i18n/use-t';
import { Button, IconButton } from './parts/button';
import { Counter, Figure } from './parts/counter';
import { Field } from './parts/field';
import { HistoryRow } from './parts/history-row';
import { ItemRow } from './parts/item-row';
import { Link } from './parts/link';
import { AllLevels, Path, PathStep } from './parts/path';
import { Rows } from './parts/rows';
import { StatusLabel } from './parts/status-label';
import { WearBar } from './parts/wear-bar';

export const TODAY = '2026-12-19';

/** What core says of a part with this interval in days, last replaced on `since`. */
function worn(interval: number, since?: string) {
  const id = '0193e1a2-7b4c-7d8e-9f01-000000000001';
  const part: Consumable = {
    id,
    kind: 'consumable',
    parentId: id,
    name: id,
    interval: { value: interval, unit: 'days' },
  };
  return wear(part, [], since, TODAY);
}

export const SUPPLIES = [
  { item: 'battery', partNumber: 'CR123A', wear: worn(365, '2023-07-27') },
  { item: 'osmosis', partNumber: 'PP-10-5M', wear: worn(180, '2026-06-02') },
  { item: 'air', partNumber: 'F7-287×130', wear: worn(180, '2026-07-05') },
  { item: 'bag', partNumber: 'VB-30', wear: worn(90, '2026-10-28') },
  { item: 'humidifier', partNumber: 'HU-4102', wear: worn(90) },
] as const;
const [BATTERY, , AIR, BAG, HUMIDIFIER] = SUPPLIES;

export const CARTRIDGE: Pick<Replacement, 'date' | 'product' | 'price'> = {
  date: '2026-06-02',
  product: { brand: 'Aquafilter', partNumber: 'PP-10-5M' },
  price: { amountMinor: 18900, currency: 'UAH' },
};

export const HELD = [
  ['rest', undefined],
  ['hover', 'hover'],
  ['pressed', 'active'],
  ['focus', 'focus-visible'],
] as const;

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-16">
    <h2 className="text-head">{title}</h2>
    {children}
  </section>
);

export const Grid = ({ children }: { children: ReactNode }) => (
  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] items-start gap-16">
    {children}
  </div>
);

export const Wide = ({ children }: { children: ReactNode }) => (
  <div className="grid items-start gap-16 wide:grid-cols-2">{children}</div>
);

export const Card = ({ children }: { children: ReactNode }) => (
  <div className="rounded-card border border-hairline bg-card p-20">{children}</div>
);

export const Shown = ({ as, children }: { as: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-8">
    <p className="text-small text-muted">{as}</p>
    {children}
  </div>
);

/** Every control and row in every state, the held ones beside the live ones [Shared parts]. */
export function SpecimenParts() {
  const t = useT();
  const language = useLanguage();
  const [inUah, ...inEur] = sums(language, [
    { amountMinor: 1_284_000, currency: 'UAH' },
    { amountMinor: 3500, currency: 'EUR' },
  ]);
  const s = t.specimen;
  const levels = (names: readonly string[]) =>
    names.map((name, i) => ({ name, href: `#level-${i + 1}` }));
  const row = ({ item, ...rest }: (typeof SUPPLIES)[number]) => ({
    ...rest,
    name: s.items[item],
    path: s.places[item],
    href: `#${item}`,
  });

  return (
    <>
      <Section title={s.button}>
        {(['filled', 'secondary', 'plain'] as const).map((variant) => {
          const look = {
            filled: { label: t.item.replaced, icon: Check },
            secondary: { label: s.cancel },
            plain: { label: t.delete, icon: Trash2 },
          }[variant];
          return (
            <Grid key={variant}>
              {HELD.map(([state, show]) => (
                <Shown key={state} as={s.states[state]}>
                  <Button variant={variant} {...look} data-show={show} />
                </Shown>
              ))}
              <Shown as={s.states.busy}>
                <Button variant={variant} {...look} busy />
              </Shown>
            </Grid>
          );
        })}
        <Grid>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <span>
                <IconButton icon={X} label={t.close} data-show={show} />
              </span>
            </Shown>
          ))}
          <Shown as={s.states.busy}>
            <span>
              <IconButton icon={X} label={t.close} busy />
            </span>
          </Shown>
        </Grid>
      </Section>

      <Section title={s.link}>
        <Grid>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <span className="flex min-h-[44px] items-center">
                <Link href="#history" data-show={show}>
                  {s.allHistory}
                </Link>
              </span>
            </Shown>
          ))}
        </Grid>
      </Section>

      <Section title={s.fieldOnCard}>
        <Card>
          <Grid>
            <Field label={s.states.rest} defaultValue={s.fieldValue} />
            <Field label={s.states.hover} defaultValue={s.fieldValue} data-show="hover" />
            <Field label={s.states.focus} defaultValue={s.fieldValue} data-show="focus-visible" />
            <Field label={s.states.invalid} error={s.enterName} />
            <Field label={s.states.readOnly} defaultValue={s.fieldValue} readOnly />
          </Grid>
        </Card>
      </Section>
      <Section title={s.fieldOnPage}>
        <Grid>
          <Field on="page" label={s.states.rest} defaultValue={s.fieldValue} />
          <Field on="page" label={s.states.hover} defaultValue={s.fieldValue} data-show="hover" />
          <Field on="page" label={s.states.invalid} error={s.enterName} />
        </Grid>
      </Section>

      <Section title={s.counter}>
        <Grid>
          <Shown as={s.states.rest}>
            <Counter href="#overdue" count={2} caption={t.wear.status.overdue} overdue />
          </Shown>
          <Shown as={s.states.zero}>
            <Counter href="#overdue" count={0} caption={t.wear.status.overdue} overdue />
          </Shown>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <Counter href="#soon" count={2} caption={t.supplies.show.in30days} data-show={show} />
            </Shown>
          ))}
          <Shown as={s.states.sum}>
            <Figure href="#spent" figure={inUah} caption={t.spentIn(2026)} />
          </Shown>
          <Shown as={s.states.twoCurrencies}>
            <Figure href="#spent" figure={inUah} more={inEur} caption={t.spentIn(2026)} />
          </Shown>
          <Shown as={s.states.noPrices}>
            <Figure href="#spent" figure={undefined} caption={t.noPricesIn(2026)} />
          </Shown>
        </Grid>
      </Section>

      <Section title={s.wear}>
        <Card>
          <Grid>
            {SUPPLIES.toReversed().map(({ item, wear }) => (
              <div key={item} className="flex flex-col gap-8">
                <div className="flex flex-wrap items-center justify-between gap-x-12">
                  <StatusLabel wear={wear} />
                  {wear.share !== undefined && (
                    <span className="font-data text-row">{percent(language, wear.share)}</span>
                  )}
                </div>
                <WearBar wear={wear} />
              </div>
            ))}
          </Grid>
        </Card>
      </Section>

      <Section title={s.row}>
        <Wide>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <Rows>
                <ItemRow {...row(BATTERY)} data-show={show} />
              </Rows>
            </Shown>
          ))}
          <Shown as={s.states.open}>
            <Rows>
              <ItemRow {...row(BATTERY)} open />
            </Rows>
          </Shown>
          <Shown as={s.states.hover}>
            <Rows>
              <ItemRow {...row(BAG)} data-show="hover" />
            </Rows>
          </Shown>
        </Wide>
      </Section>

      <Section title={s.step}>
        <Card>
          <Grid>
            {HELD.map(([state, show]) => (
              <Shown key={state} as={s.states[state]}>
                <span className="flex min-h-[44px] items-center text-small">
                  <PathStep href="#level-2" data-show={show}>
                    {s.places.osmosis[1]}
                  </PathStep>
                </span>
                <span className="flex min-h-[44px] items-center text-small">
                  <AllLevels levels={5} open={false} data-show={show} />
                </span>
              </Shown>
            ))}
          </Grid>
        </Card>
        <div className="grid items-start gap-16 wide:grid-cols-[repeat(auto-fill,22.5rem)]">
          <Shown as={s.states.fits}>
            <Card>
              <Path levels={levels(s.places.osmosis)} />
            </Card>
          </Shown>
          <Shown as={s.states.deep}>
            <Card>
              <Path levels={levels(s.places.air)} />
            </Card>
          </Shown>
        </div>
      </Section>

      <Section title={s.item}>
        <div className="grid items-start gap-16 wide:grid-cols-[repeat(auto-fill,22.5rem)]">
          {[BATTERY, AIR].map(({ item, wear }) => (
            <Card key={item}>
              <p className="text-head">{s.items[item]}</p>
              <div className="mt-12 flex flex-wrap items-end justify-between gap-x-12">
                <span className="font-data text-big">{percent(language, wear.share!)}</span>
                <StatusLabel wear={wear} days />
              </div>
              <div className="mt-12">
                <WearBar wear={wear} large />
              </div>
            </Card>
          ))}
          <Card>
            <p className="text-head">{s.items.humidifier}</p>
            <div className="mt-12 flex flex-col gap-12">
              <StatusLabel wear={HUMIDIFIER.wear} />
              <p>{t.item.noData}</p>
              <Button variant="secondary" label={t.item.setDate} />
            </div>
          </Card>
        </div>
      </Section>

      <Section title={s.historyRow}>
        <Wide>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <Rows>
                <HistoryRow
                  replacement={CARTRIDGE}
                  person={s.people.olia}
                  onOpen={() => {}}
                  data-show={show}
                />
              </Rows>
            </Shown>
          ))}
          <Shown as={s.list}>
            <Rows>
              <HistoryRow
                replacement={{ ...CARTRIDGE, note: s.note }}
                person={s.people.taras}
                onOpen={() => {}}
              />
              <HistoryRow replacement={{ date: '2026-01-12', product: {} }} onOpen={() => {}} />
            </Rows>
          </Shown>
          <Shown as={s.historyTab}>
            <Rows>
              <HistoryRow
                item={s.items.osmosis}
                replacement={CARTRIDGE}
                person={s.people.olia}
                onOpen={() => {}}
              />
              <HistoryRow
                item={s.items.bag}
                replacement={{
                  date: TODAY,
                  product: { brand: 'Bosch', partNumber: 'VB-30' },
                  price: { amountMinor: 9600, currency: 'UAH' },
                }}
                person={s.people.taras}
                gone
                onOpen={() => {}}
              />
              <HistoryRow
                item={s.items.battery}
                replacement={{
                  date: '2026-05-04',
                  product: { partNumber: 'CR123A' },
                  price: { amountMinor: 32000, currency: 'UAH' },
                }}
                gone
                counts={false}
                onOpen={() => {}}
              />
              {/* Browsers disagree on the forint's decimals, so this row shows ours win [Prices]. */}
              <HistoryRow
                item={s.items.humidifier}
                replacement={{
                  date: '2026-03-08',
                  product: { partNumber: 'HU-4102' },
                  price: { amountMinor: 150000, currency: 'HUF' },
                }}
                person={s.people.olia}
                onOpen={() => {}}
              />
            </Rows>
          </Shown>
        </Wide>
      </Section>
    </>
  );
}
