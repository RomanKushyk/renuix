import type { Op } from '@renuix/core';
import type { ReactNode } from 'react';
import { coefficientFormFor } from '../coefficients/coefficient-form';
import type { Dict } from '../i18n/messages';
import { type Over, formFor } from '../item/change-replacement';
import { ChangeError, Waiting } from '../parts/states';
import { nodeFormFor } from '../rooms/node-form';
import { homeFormFor } from '../settings/home-form';
import { useOpenForm } from '../shell/forms';
import { useNextStep } from './next-step';
import type { useMyHome } from './use-home';

const DONE: Record<Op['op'], keyof Dict['refusal']['undone']> = {
  'home.create': 'created',
  'home.update': 'edited',
  'node.create': 'created',
  'node.update': 'edited',
  'node.move': 'moved',
  'node.delete': 'deleted',
  'node.restore': 'undone',
  'replacement.log': 'replaced',
  'replacement.edit': 'edited',
  'replacement.delete': 'deleted',
  'replacement.restore': 'undone',
  'label.create': 'created',
  'label.point': 'edited',
  'coefficient.create': 'created',
  'coefficient.update': 'edited',
  'coefficient.delete': 'deleted',
  'coefficient.restore': 'undone',
};

/** What is said on a thing whose change waits or was refused; null when there is no such change, or
 *  none of `kinds`. */
export function useChangeNotes(home: ReturnType<typeof useMyHome>, kinds?: readonly Op['op'][]) {
  const takeStep = useNextStep(home);
  const openForm = useOpenForm();
  /** `item` is named over the form that is given back, where no card is under it. */
  return (about: string, item?: Over): ReactNode => {
    const unsaved = home.said(about, kinds);
    if (!unsaved) return null;
    if (!('error' in unsaved)) return <Waiting />;
    return (
      <ChangeError
        change={DONE[unsaved.op.op]}
        error={unsaved.error}
        onStep={() =>
          takeStep(unsaved, () => {
            const form =
              formFor(unsaved.op, home.state, item) ??
              nodeFormFor(unsaved.op, home.undone(about), home.state) ??
              coefficientFormFor(unsaved.op, home.state) ??
              homeFormFor(unsaved.op, home.undone(about), home.state);
            if (form) openForm(form);
          })
        }
      />
    );
  };
}
