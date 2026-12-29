import { type HomeState, type Price, children, homeHistory, spent, supplies } from '@renuix/core';
import { createLink } from '@tanstack/react-router';
import { Plus, Settings, SlidersHorizontal } from 'lucide-react';
import type { ReactNode } from 'react';
import { NoRooms } from '../first-home/no-rooms';
import { sums, useToday } from '../format';
import { useLanguage, useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Counter, Figure } from '../parts/counter';
import { NavRow } from '../parts/nav-row';
import { Rows } from '../parts/rows';
import { Empty } from '../parts/states';
import { AddNode } from '../rooms/node-form';
import { useOpenForm } from '../shell/forms';
import { Screen } from '../shell/screen';
import { countsOf } from '../supplies/arrange';
import { WhenRead, isRefused } from './not-read';
import { useMyHome } from './use-home';

const CounterLink = createLink(Counter);
const FigureLink = createLink(Figure);
const RowLink = createLink(NavRow);

/** The home itself: four figures, each the way to the list it counts [Navigation and Home, Home]. */
export function HomeScreen() {
  const t = useT();
  const home = useMyHome();
  const name = isRefused(home.reads) ? undefined : home.state.home?.value.name;
  return (
    <Screen name={t.nav.home} of={name}>
      <WhenRead home={home} shapes={<HomeShapes isNamed={name !== undefined} />}>
        <Figures state={home.state} />
      </WhenRead>
      <div className="mt-12">
        <Rows>
          <RowLink to="/home/coefficients" icon={SlidersHorizontal} label={t.coefficients} />
          <RowLink to="/home/settings" icon={Settings} label={t.settings.name} />
        </Rows>
      </div>
    </Screen>
  );
}

function Figures({ state }: { state: HomeState }) {
  const t = useT();
  const language = useLanguage();
  const today = useToday();
  const openForm = useOpenForm();
  const all = supplies(state, state.homeId, today);
  if (children(state, state.homeId).length === 0) return <NoRooms of="supplies" />;
  if (all.length === 0)
    return (
      <Empty title={t.empty.nothingYet.title} text={t.empty.nothingYet.text}>
        <Button
          icon={Plus}
          label={t.empty.nothingYet.action}
          onClick={() => openForm(<AddNode place="" />)}
        />
      </Empty>
    );

  const { show } = t.supplies;
  const { overdue, in30days, noSpare } = countsOf(state, all, undefined, today);
  const year = Number(today.slice(0, 4));
  const paid = paidIn(state, year);
  const [first, ...others] = paid ? sums(language, paid) : [];
  return (
    <Cards>
      <li className="flex">
        <CounterLink
          to="/supplies"
          search={{ show: 'overdue' }}
          count={overdue}
          caption={show.overdue}
          overdue
        />
      </li>
      <li className="flex">
        <CounterLink
          to="/supplies"
          search={{ show: 'in30days' }}
          count={in30days}
          caption={show.in30days}
        />
      </li>
      <li className="flex">
        <CounterLink
          to="/supplies"
          search={{ show: 'noSpare' }}
          count={noSpare}
          caption={show.noSpare}
        />
      </li>
      <li className="flex">
        <FigureLink
          to="/history"
          search={{ year }}
          figure={first}
          more={others}
          caption={paid ? t.spentIn(year) : t.noPricesIn(year)}
        />
      </li>
    </Cards>
  );
}

/** What was paid in a year, a sum for each currency; undefined when what counts has no price, which is
 *  not 0. Nothing replaced is a true 0, and so are prices that were all taken out of the spending. */
function paidIn(state: HomeState, year: number): Price[] | undefined {
  const rows = homeHistory(state, { year });
  const paid = spent(state, rows);
  if (paid.length > 0) return paid;
  const isPriced = rows.some(({ replacement }) => replacement.price);
  if (rows.some(({ counts }) => counts) || (rows.length > 0 && !isPriced)) return undefined;
  return [{ amountMinor: 0, currency: state.home!.value.currency }];
}

/** Their own width decides how many stand in a row, not the window's. */
const Cards = (props: { children: ReactNode }) => (
  <div className="@container">
    <ul className="grid gap-8 @min-[20rem]:grid-cols-2 @min-[40rem]:grid-cols-4 wide:gap-12">
      {props.children}
    </ul>
  </div>
);

const SHAPES = [
  ['w-[28%]', 'w-[56%]'],
  ['w-[21%]', 'w-[56%]'],
  ['w-[25%]', 'w-[56%]'],
  ['w-[61%]', 'w-[56%]'],
] as const;

/** The name and the four cards before they arrive, as tall as they will be. */
const HomeShapes = ({ isNamed }: { isNamed: boolean }) => (
  <>
    {!isNamed && (
      // Up to where the name will stand, 4 under the title.
      <div className="-mt-12 mb-16 flex h-(--text-small--line-height) breathe items-center">
        <div className="h-12 w-[26%] rounded-[4px] bg-hairline" />
      </div>
    )}
    <Cards>
      {SHAPES.map(([figure, caption]) => (
        <li key={figure} className="rounded-card border border-hairline bg-card p-12">
          <div className="breathe">
            <div className="flex h-(--text-kpi--line-height) items-center">
              <div className={`h-20 rounded-[4px] bg-hairline ${figure}`} />
            </div>
            <div className="mt-4 flex h-(--text-label--line-height) items-center">
              <div className={`h-8 rounded-[4px] bg-hairline ${caption}`} />
            </div>
          </div>
        </li>
      ))}
    </Cards>
  </>
);
