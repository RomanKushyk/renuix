import { ListFilter, Pencil, Plus, Settings, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { price } from './format';
import { useLanguage, useT } from './i18n/use-t';
import { ListButton } from './parts/button';
import { type Choice, Choices } from './parts/choices';
import { Filters, Tag } from './parts/filters';
import { GroupHeading } from './parts/group-heading';
import { Grip } from './parts/grip';
import { Grouping } from './parts/grouping';
import { Icon } from './parts/icon';
import { NavRow } from './parts/nav-row';
import { OverdueCount } from './parts/overdue-count';
import { Rows } from './parts/rows';
import { Select } from './parts/select';
import { Gone } from './parts/states';
import { TitleAction } from './parts/title-action';
import { Screen } from './shell/screen';
import type { Show } from './supplies/arrange';
import { Card, CARTRIDGE, Grid, HELD, Section, Shown, SUPPLIES, Wide } from './specimen-parts';

const ALL = 'all';
const YEARS = ['2026', '2025', '2024'];

/** What stands over a list and between its groups, in every state [Supplies and rooms; Item card]. */
export function SpecimenLists() {
  const t = useT();
  const language = useLanguage();
  const s = t.specimen;
  const words = t.supplies;
  const [choice, setChoice] = useState<Show>('overdue');
  const [show, setShow] = useState<Show>('overdue');
  const [room, setRoom] = useState('osmosis');
  const [year, setYear] = useState('2026');
  const [item, setItem] = useState('air');
  const [status, setStatus] = useState('status');
  const [period, setPeriod] = useState('year');

  const four: Choice<Show>[] = [
    { value: ALL, label: words.show.all, count: 14 },
    { value: 'overdue', label: words.show.overdue, count: 3 },
    { value: 'in30days', label: words.show.in30days, count: 0 },
    { value: 'noSpare', label: words.show.noSpare, count: 120 },
  ];
  const rooms = [
    { value: ALL, label: words.room.all },
    ...SUPPLIES.map(({ item }) => ({ value: item as string, label: s.places[item][0]! })),
  ];
  const items = [
    { value: ALL, label: t.history.item.all },
    ...SUPPLIES.map(({ item }) => ({ value: item as string, label: s.items[item] })),
  ];
  const years = [
    { value: ALL, label: t.history.year.all },
    ...YEARS.map((y) => ({ value: y, label: y })),
  ];
  const groupings = Object.entries(words.by).map(([value, label]) => ({ value, label }));
  const periods = Object.entries(t.history.by).map(([value, label]) => ({ value, label }));
  /** The tag of a select, once it narrows the list. */
  const tag = (
    key: string,
    options: readonly { value: string; label: string }[],
    value: string,
    set: (value: string) => void,
  ) =>
    value === ALL
      ? []
      : [
          {
            key,
            label: options.find((option) => option.value === value)!.label,
            onRemove: () => set(ALL),
          },
        ];
  const [KITCHEN] = s.places.osmosis;

  return (
    <>
      <Section title={s.overdueCount}>
        <div className="flex gap-16">
          {[1, 99, 100].map((count) => (
            <OverdueCount key={count} count={count} />
          ))}
        </div>
      </Section>

      <Section title={s.titleActions}>
        <div>
          <Screen
            name={s.longTitle}
            actions={
              <>
                <TitleAction icon={Pencil} label={t.item.edit} />
                <TitleAction icon={Plus} label={t.empty.nothingYet.action} />
              </>
            }
          />
        </div>
        <Grid>
          {HELD.map(([state, show]) => (
            <Shown key={state} as={s.states[state]}>
              <span>
                <TitleAction icon={Plus} label={t.empty.nothingYet.action} data-show={show} />
              </span>
            </Shown>
          ))}
        </Grid>
      </Section>

      <Section title={s.choices}>
        {HELD.map(([state, held]) => (
          <Shown key={state} as={s.states[state]}>
            <Choices
              name={words.show.name}
              value={choice}
              options={four}
              onChange={setChoice}
              data-show={held}
            />
          </Shown>
        ))}
      </Section>

      <Section title={s.select}>
        <Card>
          <Grid>
            {([['rest'], ['hover', 'hover'], ['focus', 'focus-visible']] as const).map(
              ([state, held]) => (
                <Select
                  key={state}
                  label={s.states[state]}
                  value={item}
                  options={items}
                  onChange={setItem}
                  data-show={held}
                />
              ),
            )}
          </Grid>
        </Card>
      </Section>

      <Section title={s.grouping}>
        <Grid>
          {HELD.map(([state, held]) => (
            <Shown key={state} as={s.states[state]}>
              <span>
                <Grouping
                  value={status}
                  options={groupings}
                  onChange={setStatus}
                  data-show={held}
                />
              </span>
            </Shown>
          ))}
        </Grid>
      </Section>

      <Section title={s.filters}>
        <Grid>
          {HELD.map(([state, held]) => (
            <Shown key={state} as={s.states[state]}>
              <span>
                <ListButton
                  icon={<Icon of={ListFilter} size={16} />}
                  label={t.filters.name}
                  data-show={held}
                />
              </span>
              <span>
                <Tag label={KITCHEN!} data-show={held} />
              </span>
            </Shown>
          ))}
        </Grid>
        <Shown as={t.nav.supplies}>
          <Filters
            choices={{
              name: words.show.name,
              label: words.show.label,
              value: show,
              all: ALL,
              options: four,
              onChange: setShow,
            }}
            tags={tag('room', rooms, room, setRoom)}
            onClear={() => {
              setShow(ALL);
              setRoom(ALL);
            }}
            grouping={<Grouping value={status} options={groupings} onChange={setStatus} />}
          >
            <Select label={words.room.name} value={room} options={rooms} onChange={setRoom} />
          </Filters>
        </Shown>
        <Shown as={s.filtersHistory}>
          <Filters
            tags={[
              ...tag('year', years, year, setYear),
              ...tag('room', rooms, room, setRoom),
              ...tag('item', items, item, setItem),
            ]}
            onClear={() => {
              setYear(ALL);
              setRoom(ALL);
              setItem(ALL);
            }}
            grouping={<Grouping value={period} options={periods} onChange={setPeriod} />}
          >
            <Select label={t.history.year.name} value={year} options={years} onChange={setYear} />
            <Select label={words.room.name} value={room} options={rooms} onChange={setRoom} />
            <Select label={t.history.item.name} value={item} options={items} onChange={setItem} />
          </Filters>
        </Shown>
      </Section>

      <Section title={s.groupHeading}>
        <Wide>
          {HELD.map(([state, held]) => (
            <Shown key={state} as={s.states[state]}>
              <GroupHeading
                name={KITCHEN!}
                link={{ href: '#kitchen' }}
                overdue={1}
                count={14}
                data-show={held}
              />
            </Shown>
          ))}
          <GroupHeading name={t.wear.status.dueSoon} count={2} />
          <GroupHeading name={s.places.bag[0]!} link={{ href: '#pantry' }} count={0} />
          <GroupHeading
            name={s.places.air[3]!}
            way={s.places.air.slice(1, 3)}
            link={{ href: '#purifier' }}
            overdue={99}
            count={240}
          />
          <GroupHeading name={s.longTitle} link={{ href: '#big' }} overdue={100} count={1240} />
          <GroupHeading name={YEARS[0]!}>
            <span className="font-data">{price(language, CARTRIDGE.price!)}</span>
          </GroupHeading>
        </Wide>
      </Section>

      <Section title={s.grip}>
        <Wide>
          {HELD.map(([state, held]) => (
            <Shown key={state} as={s.states[state]}>
              <Grip
                name={KITCHEN!}
                moves={['top', 'up', 'down', 'bottom']}
                onMove={() => {}}
                data-show={held}
              />
            </Shown>
          ))}
          <GroupHeading
            name={KITCHEN!}
            link={{ href: '#kitchen' }}
            overdue={1}
            count={14}
            grip={<Grip name={KITCHEN!} moves={['down', 'bottom']} onMove={() => {}} />}
          />
        </Wide>
      </Section>

      <Section title={s.navRow}>
        <Wide>
          {HELD.map(([state, held]) => (
            <Shown key={state} as={s.states[state]}>
              <Rows>
                <NavRow icon={Settings} label={t.settings.name} href="#settings" data-show={held} />
              </Rows>
            </Shown>
          ))}
          <Rows>
            <NavRow icon={SlidersHorizontal} label={t.coefficients} href="#coefficients" />
            <NavRow icon={Settings} label={t.settings.name} href="#settings" />
          </Rows>
          <Rows>
            <NavRow label={t.settings.home} value={t.firstHome.home} href="#home" />
            <NavRow label={t.settings.appearance} value={s.longTitle} href="#appearance" />
          </Rows>
        </Wide>
      </Section>

      <Section title={s.gone}>
        <Wide>
          <Gone what="place" href="#rooms" />
          <Gone what="item" href="#supplies" />
        </Wide>
      </Section>
    </>
  );
}
