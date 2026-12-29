import { type Coefficient, appliesTo } from '@renuix/core';
import { Plus } from 'lucide-react';
import { factor } from '../format';
import { useChangeNotes } from '../home/change-notes';
import { WhenRead, isLibraryRead } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useLanguage, useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { GroupHeading } from '../parts/group-heading';
import { ROW, ROW_CONTROL, Rows } from '../parts/rows';
import { Empty, MessageCard } from '../parts/states';
import { TitleAction } from '../parts/title-action';
import { WayUp } from '../rooms/path-to';
import { useOpenForm } from '../shell/forms';
import { useMark } from '../shell/landing';
import { Screen } from '../shell/screen';
import { AddCoefficient, ChangeCoefficient, groupsOf } from './coefficient-form';

/** The one place where a coefficient is made (R-ITEM-4) [Forms and organising]. */
export function Library() {
  const t = useT();
  const words = t.coefficient;
  const language = useLanguage();
  const home = useMyHome();
  const openForm = useOpenForm();
  const groups = groupsOf(home.state, language);
  const add = {
    icon: Plus,
    label: words.add,
    onClick: () => openForm(<AddCoefficient />),
  };
  return (
    <Screen
      name={t.coefficients}
      above={<WayUp to="/home">{t.nav.home}</WayUp>}
      // With none the empty card has it.
      actions={isLibraryRead(home.reads) && groups.length > 0 && <TitleAction {...add} />}
    >
      <WhenRead home={home} needs="library" shapes={<LibraryShapes />}>
        <UnsentDeletes home={home} />
        {groups.length === 0 ? (
          <Empty title={t.empty.noCoefficients.title} text={t.empty.noCoefficients.text}>
            <Button {...add} />
          </Empty>
        ) : (
          <div className="flex flex-col gap-20">
            {groups.map(({ scope, rows }) => (
              <section key={scope}>
                <GroupHeading name={words.groups[scope]} />
                <div className="mt-8">
                  <Rows>
                    {rows.map((one) => (
                      <CoefficientRow key={one.id} coefficient={one} home={home} />
                    ))}
                  </Rows>
                </div>
              </section>
            ))}
          </div>
        )}
      </WhenRead>
    </Screen>
  );
}

const DELETE = ['coefficient.delete'] as const;

/** The deletes that wait or did not arrive, each under its name: they have taken their rows away. */
function UnsentDeletes({ home }: { home: ReturnType<typeof useMyHome> }) {
  const noteOn = useChangeNotes(home, DELETE);
  const { state, said } = home;
  const unsent = Object.values(state.coefficients).filter(
    ({ deleted, value }) => deleted && said(value.id, DELETE),
  );
  return (
    <div className="flex flex-col gap-12 not-empty:mb-12">
      {unsent.map(({ value: { id, name } }) => (
        <MessageCard key={id} name={name}>
          {noteOn(id)}
        </MessageCard>
      ))}
    </div>
  );
}

function CoefficientRow({
  coefficient,
  home,
}: {
  coefficient: Coefficient;
  home: ReturnType<typeof useMyHome>;
}) {
  const t = useT();
  const words = t.coefficient;
  const language = useLanguage();
  const openForm = useOpenForm();
  const { id, name, factor: by, scope } = coefficient;
  const note = useChangeNotes(home)(id);
  const mark = useMark([id]);
  const count = scope === 'item' ? appliesTo(home.state, id) : undefined;
  return (
    <li {...mark.row} className={ROW}>
      {mark.veil}
      <button
        type="button"
        {...mark.link}
        onClick={() => openForm(<ChangeCoefficient coefficient={coefficient} />)}
        className={`${ROW_CONTROL} flex w-full items-baseline justify-between gap-x-12`}
      >
        <span className="min-w-0">
          <span className="block">{name}</span>
          <span className="mt-4 block text-small text-muted">
            {count === undefined
              ? words.everyItem
              : count === 0
                ? words.notApplied
                : t.items(count)}
          </span>
        </span>
        <span className="shrink-0 font-data text-body whitespace-nowrap">
          {factor(language, by)}
        </span>
      </button>
      {note && <div className="mt-12">{note}</div>}
    </li>
  );
}

const SHAPES = [
  ['w-[36%]', ['w-[46%]']],
  ['w-[48%]', ['w-[58%]', 'w-[40%]', 'w-[50%]']],
] as const;

/** Two headings and four rows before the first ones arrive. */
const LibraryShapes = () => (
  <div className="flex flex-col gap-20">
    {SHAPES.map(([heading, names]) => (
      <div key={heading}>
        <div className="flex h-(--text-row--line-height) breathe items-center px-16">
          <div className={`h-16 rounded-[4px] bg-hairline ${heading}`} />
        </div>
        <div className="mt-8">
          <Rows>
            {names.map((name) => (
              <li key={name} className="p-16">
                <div className="breathe">
                  <div className="flex h-(--text-row--line-height) items-center">
                    <div className={`h-16 rounded-[4px] bg-hairline ${name}`} />
                  </div>
                  <div className="mt-4 flex h-(--text-small--line-height) items-center">
                    <div className="h-12 w-[22%] rounded-[4px] bg-hairline" />
                  </div>
                </div>
              </li>
            ))}
          </Rows>
        </div>
      </div>
    ))}
  </div>
);
