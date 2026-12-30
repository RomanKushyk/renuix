import { children } from '@renuix/core';
import { Plus } from 'lucide-react';
import { useChangeNotes } from '../home/change-notes';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Empty, MessageCard } from '../parts/states';
import { AddNode } from '../rooms/node-form';
import { useOpenForm } from '../shell/forms';

/** What to do first. */
export function NoRooms({ of }: { of: 'supplies' | 'rooms' }) {
  const { empty, thing } = useT();
  const openForm = useOpenForm();
  const { state, reads } = useMyHome();
  if (!reads.nodes.known || children(state, state.homeId).length > 0) return null;
  return (
    <Empty
      title={of === 'rooms' ? empty.noRooms.title : empty.nothingYet.title}
      text={empty.noRooms.text}
    >
      <Button icon={Plus} label={thing.addRoom} onClick={() => openForm(<AddNode />)} />
    </Empty>
  );
}

/** A change of the home itself that failed: it has no item to stand on [Shared parts]. */
export function HomeUnchanged() {
  const home = useMyHome();
  const { state, said } = home;
  const noteOn = useChangeNotes(home);
  const unsaved = said(state.homeId);
  if (!unsaved || !('error' in unsaved) || unsaved.op.op !== 'home.update') return null;

  const { fields } = unsaved.op;
  return (
    <div className="mb-12">
      <MessageCard name={typeof fields.name === 'string' ? fields.name : state.home?.value.name}>
        {noteOn(state.homeId)}
      </MessageCard>
    </div>
  );
}
