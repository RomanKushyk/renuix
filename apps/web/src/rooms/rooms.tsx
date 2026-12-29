import { children } from '@renuix/core';
import { Plus } from 'lucide-react';
import { NoRooms } from '../first-home/no-rooms';
import { WhenRead, isRefused } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { TitleAction } from '../parts/title-action';
import { useOpenForm } from '../shell/forms';
import { Screen } from '../shell/screen';
import { AddNode } from './node-form';
import { RoomCard, RoomCards, RoomShapes } from './room-card';

/** A card for each room, in the person's own order [Supplies and rooms, Rooms]. */
export function Rooms() {
  const t = useT();
  const home = useMyHome();
  const { state, reads } = home;
  const openForm = useOpenForm();
  const rooms = children(state, state.homeId);
  return (
    <Screen
      name={t.nav.rooms}
      actions={
        // With no rooms the empty card has it.
        rooms.length > 0 &&
        !isRefused(reads) && (
          <TitleAction icon={Plus} label={t.thing.addRoom} onClick={() => openForm(<AddNode />)} />
        )
      }
    >
      <WhenRead home={home} needs="rooms" shapes={<RoomShapes />}>
        <NoRooms of="rooms" />
        {rooms.length > 0 && (
          <RoomCards>
            {rooms.map((room) => (
              <RoomCard key={room.id} room={room} home={home} />
            ))}
          </RoomCards>
        )}
      </WhenRead>
    </Screen>
  );
}
