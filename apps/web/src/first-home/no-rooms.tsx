import { children } from '@renuix/core';
import { useNavigate } from '@tanstack/react-router';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { refusalOf } from '../parts/refusals';
import { ChangeError, Empty, MessageCard } from '../parts/states';
import { useSignInAgain } from '../session';

/** What to do first. Its button comes with the form of a room (#89). */
export function NoRooms({ of }: { of: 'supplies' | 'rooms' }) {
  const { empty } = useT();
  const { state, reads } = useMyHome();
  if (!reads.nodes.known || children(state, state.homeId).length > 0) return null;
  return (
    <Empty
      title={of === 'rooms' ? empty.noRooms.title : empty.nothingYet.title}
      text={empty.noRooms.text}
    />
  );
}

/** A change of the home itself that failed: it has no item to stand on [Shared parts]. */
export function HomeUnchanged() {
  const { state, said, change, retry, dismiss } = useMyHome();
  const signInAgain = useSignInAgain();
  const navigate = useNavigate();
  const unsaved = said(state.homeId);
  if (!unsaved || !('error' in unsaved) || unsaved.op.op !== 'home.update') return null;

  const { error } = unsaved;
  const { fields } = unsaved.op;
  const { step, unsaved: isUnsent } = refusalOf(error);
  function onStep() {
    if (step === 'signIn') return signInAgain();
    if (isUnsent || error === 'op.stampAhead') return retry();
    dismiss(state.homeId);
    if (step === 'edit') return void navigate({ to: '/home/settings/home' });
    if (step === 'tryAgain') change((base) => ({ ...base, op: 'home.update', fields }));
    else retry();
  }
  return (
    <div className="mb-12">
      <MessageCard name={typeof fields.name === 'string' ? fields.name : state.home?.value.name}>
        <ChangeError change="edited" error={error} onStep={onStep} />
      </MessageCard>
    </div>
  );
}
