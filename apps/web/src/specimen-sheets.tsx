import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { date, percent } from './format';
import { useLanguage, useT } from './i18n/use-t';
import { Button } from './parts/button';
import { Field } from './parts/field';
import { ItemRow } from './parts/item-row';
import { Path } from './parts/path';
import { Rows } from './parts/rows';
import { Sheet } from './parts/sheet';
import {
  ChangeError,
  Empty,
  Loading,
  MessageCard,
  NotLoaded,
  Offline,
  Waiting,
} from './parts/states';
import { StatusLabel } from './parts/status-label';
import { type Undoable, UndoMessage } from './parts/undo-message';
import { WearBar } from './parts/wear-bar';
import { CARTRIDGE, Section, SUPPLIES, Wide } from './specimen-parts';

type Item = (typeof SUPPLIES)[number];
const [BATTERY, OSMOSIS, AIR, BAG] = SUPPLIES;

/** The sheets and the undo message, live, and every state of a list [Shared parts]. */
export function SpecimenSheets() {
  const t = useT();
  const language = useLanguage();
  const s = t.specimen;
  const [item, setItem] = useState<Item>(OSMOSIS);
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<Undoable>();
  const [visit, setVisit] = useState(0);

  const row = ({ item, partNumber, wear }: Item) => ({
    name: s.items[item],
    path: s.places[item],
    partNumber,
    wear,
    href: `#${item}`,
  });
  const change = (kind: Undoable['kind']) =>
    setMessage({ kind, name: s.items[item.item], undo: () => {} });
  const nothing = () => {};

  return (
    <>
      <Section title={s.sheets}>
        <div className="grid items-start gap-20 docked:grid-cols-[1fr_22.5rem]">
          <Rows>
            {SUPPLIES.map((supply) => (
              <ItemRow
                key={supply.item}
                {...row(supply)}
                open={opened && item === supply}
                onClick={(event) => {
                  event.preventDefault();
                  setItem(supply);
                  setOpened(true);
                }}
              />
            ))}
          </Rows>
          <Sheet
            key={item.item}
            holds="item"
            open={opened}
            title={s.items[item.item]}
            above={
              <Path
                levels={s.places[item.item].map((name, i) => ({ name, href: `#level-${i + 1}` }))}
              />
            }
            onClose={() => setOpened(false)}
          >
            <div className="mt-12 flex flex-wrap items-end justify-between gap-x-12">
              {item.wear.share !== undefined && (
                <span className="font-data text-big">{percent(language, item.wear.share)}</span>
              )}
              <StatusLabel wear={item.wear} days />
            </div>
            <div className="mt-12">
              <WearBar wear={item.wear} large />
            </div>
            <div className="mt-24 flex flex-col gap-8">
              <Button icon={Check} label={s.replaced} onClick={() => change('replaced')} />
              <Button
                variant="plain"
                icon={Pencil}
                label={s.edit}
                onClick={() => setEditing(true)}
              />
              <Button
                variant="plain"
                icon={Trash2}
                label={s.delete}
                onClick={() => {
                  change('deleted');
                  setOpened(false);
                }}
              />
            </div>
          </Sheet>
        </div>
        <Sheet
          holds="form"
          open={editing}
          title={s.editReplacement}
          onClose={() => setEditing(false)}
        >
          <form
            className="mt-12 flex flex-col gap-16"
            onSubmit={(event) => {
              event.preventDefault();
              setEditing(false);
            }}
          >
            <Field label={s.fields.date} defaultValue={date(CARTRIDGE.date)} />
            <Field label={s.fields.fitted} defaultValue={CARTRIDGE.product.partNumber} />
            <Field label={s.fields.note} />
            <Button type="submit" label={s.save} />
          </form>
        </Sheet>
        <UndoMessage message={message} onClose={() => setMessage(undefined)} />
      </Section>

      <Section title={s.messages}>
        <Offline offline />
        <Wide>
          <MessageCard name={s.items.humidifier}>
            <ChangeError change="created" error="op.parentNotFound" onStep={nothing} />
          </MessageCard>
          <MessageCard>
            <ChangeError change="edited" error="api.notAMember" onStep={nothing} />
          </MessageCard>
          <NotLoaded error="api.unavailable" older={false} onStep={nothing} />
          <NotLoaded error="auth.sessionExpired" older onStep={nothing} />
          <NotLoaded error="api.notAMember" older={false} onStep={nothing} />
          <Rows>
            <ItemRow {...row(OSMOSIS)} note={<Waiting />} />
            <ItemRow
              {...row(BAG)}
              note={<ChangeError change="replaced" error="op.stampAhead" onStep={nothing} />}
            />
          </Rows>
          <Rows>
            <ItemRow
              {...row(AIR)}
              note={<ChangeError change="moved" error="api.unavailable" onStep={nothing} />}
            />
            <ItemRow
              {...row(BATTERY)}
              note={<ChangeError change="deleted" error="auth.sessionExpired" onStep={nothing} />}
            />
          </Rows>
        </Wide>
      </Section>

      <Section title={s.loading}>
        <Wide>
          <div>
            <Loading key={visit} />
          </div>
          <span>
            <Button variant="secondary" label={s.reload} onClick={() => setVisit(visit + 1)} />
          </span>
        </Wide>
      </Section>

      <Section title={s.empty}>
        <Wide>
          <Empty title={t.empty.nothingYet.title} text={t.empty.nothingYet.text}>
            <Button icon={Plus} label={t.empty.nothingYet.action} />
          </Empty>
          <Empty title={t.empty.nothingFound.title(s.search)} text={t.empty.nothingFound.text}>
            <Button variant="secondary" label={t.empty.nothingFound.action} />
          </Empty>
          <Empty
            title={t.empty.nothingDue.title}
            text={
              <>
                {t.empty.nothingDue.next(s.items.bag)}
                <span className="font-data">{date(BAG.wear.dueOn!)}</span>.
              </>
            }
          >
            <Button variant="secondary" label={t.empty.nothingDue.action} />
          </Empty>
        </Wide>
      </Section>
    </>
  );
}
