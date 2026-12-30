import type { Home } from '@renuix/core';
import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';
import { currencyIn } from '../currencies';
import { useChangeNotes } from '../home/change-notes';
import { isRefused, useReadAgain } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useLanguage, useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Loading, MessageCard, NotLoaded } from '../parts/states';
import { useOpenForm } from '../shell/forms';
import { ChangeHome } from './home-form';

const UPDATE = ['home.update'] as const;

/** The home's name, address and currency, and what became of a change of them. */
export function HomePage() {
  const { settings: words } = useT();
  const home = useMyHome();
  const againAfter = useReadAgain(home);
  const noteOn = useChangeNotes(home, UPDATE);
  const openForm = useOpenForm();
  const { state, reads, offline } = home;

  const isAway = isRefused(reads);
  const now = isAway ? undefined : state.home?.value;
  const error = isAway ? 'api.notAMember' : (reads.homes.error ?? (offline && 'api.unavailable'));
  // Without a connection what was read stays, and there is no answer to expect.
  const isSaid = error && !(now && offline && error === 'api.unavailable');
  if (!now && !isSaid)
    return (
      <Loading>
        <MessageCard>
          <Shapes />
        </MessageCard>
      </Loading>
    );
  return (
    <div className="flex flex-col items-start gap-12">
      <div className="w-full">
        <MessageCard>
          {isSaid && (
            <NotLoaded error={error} older={!!now} bare onStep={() => againAfter(error)()} />
          )}
          {now && <Values home={now} />}
          {now && noteOn(now.id)}
        </MessageCard>
      </div>
      {now && (
        <Button
          variant="secondary"
          icon={Pencil}
          label={words.changeHome}
          onClick={() => openForm(<ChangeHome home={now} />)}
        />
      )}
    </div>
  );
}

function Values({ home: { name, addressLabel, currency } }: { home: Home }) {
  const t = useT();
  const language = useLanguage();
  return (
    <dl className="flex flex-col gap-12">
      <Line label={t.firstHome.name}>{name}</Line>
      {addressLabel && <Line label={t.settings.address}>{addressLabel}</Line>}
      <Line label={t.currency.label}>{currencyIn(language, currency).label}</Line>
    </dl>
  );
}

/** The value drops under its label once the text leaves it no room, and stays at the right. */
const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-baseline justify-between gap-x-12">
    <dt className="text-small text-muted">{label}</dt>
    <dd className="ml-auto text-right text-body wrap-anywhere">{children}</dd>
  </div>
);

const Shapes = () => (
  <div className="flex breathe flex-col gap-12">
    {['w-[60%]', 'w-[76%]', 'w-[53%]'].map((width) => (
      <div key={width} className="flex h-(--text-body--line-height) items-center">
        <div className={`h-12 rounded-[4px] bg-hairline ${width}`} />
      </div>
    ))}
  </div>
);
