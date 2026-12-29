import { Plus } from 'lucide-react';
import { useState } from 'react';
import { date } from './format';
import { useT } from './i18n/use-t';
import { Button } from './parts/button';
import { ItemRow } from './parts/item-row';
import { Rows } from './parts/rows';
import {
  ChangeError,
  Empty,
  Loading,
  MessageCard,
  NotLoaded,
  Offline,
  Waiting,
} from './parts/states';
import { Section, SUPPLIES, Wide } from './specimen-parts';

type Item = (typeof SUPPLIES)[number];
const [BATTERY, OSMOSIS, AIR, BAG] = SUPPLIES;

/** Every state of a list [Shared parts]. */
export function SpecimenSheets() {
  const t = useT();
  const s = t.specimen;
  const [visit, setVisit] = useState(0);

  const row = ({ item, partNumber, wear }: Item) => ({
    name: s.items[item],
    path: s.places[item],
    partNumber,
    wear,
    href: `#${item}`,
  });
  const nothing = () => {};

  return (
    <>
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
