import { children } from '@renuix/core';
import { NoRooms } from '../first-home/no-rooms';
import { WhenRead } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { useT } from '../i18n/use-t';
import { Screen } from '../shell/screen';
import { RoomCard, RoomCards, RoomShapes } from './room-card';

/** A card for each room, in the person's own order [Supplies and rooms, Rooms]. */
export function Rooms() {
  const t = useT();
  const home = useMyHome();
  const { state } = home;
  const rooms = children(state, state.homeId);
  return (
    <Screen name={t.nav.rooms}>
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
