import { type HomeState, type Op, apply, emptyHome, send, startClock } from '@renuix/core';
import { expect, it } from 'vitest';
import { wayOf } from './way';

const HOME = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000000${n}`;
const [KITCHEN, HALLWAY, SHELF, BOX] = [10, 11, 12, 13].map(id) as [string, string, string, string];

let clock = startClock('00000000000000FF');
const home = [
  { id: KITCHEN, kind: 'room', parentId: HOME, name: 'Kitchen' },
  { id: HALLWAY, kind: 'room', parentId: HOME, name: 'Hallway' },
  { id: SHELF, kind: 'place', parentId: KITCHEN, name: 'Shelf' },
  { id: BOX, kind: 'place', parentId: SHELF, name: 'Box' },
].reduce<HomeState>((state, node, i) => {
  const sent = send(clock, Date.parse('2026-12-23T10:00:00.000Z') + i);
  clock = sent.clock;
  const result = apply(state, {
    id: id(20 + i),
    stamp: sent.stamp,
    op: 'node.create',
    node,
  } as Op);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}, emptyHome(HOME));

// docs/specs/navigation-and-home, The change at 768: the four in their order, then the rooms.
it.each([
  ['/supplies', '/rooms'],
  ['/rooms', '/history'],
  ['/history', '/home'],
  ['/home', '/home/coefficients'],
  ['/home', '/home/settings'],
  ['/home/settings/home', '/home/settings/data'],
  ['/home/settings/data', `/rooms/${KITCHEN}`],
  ['/rooms', `/rooms/${KITCHEN}`],
  [`/rooms/${KITCHEN}`, `/rooms/${HALLWAY}`],
  [`/rooms/${KITCHEN}`, `/rooms/${SHELF}`],
  [`/rooms/${SHELF}`, `/rooms/${BOX}`],
  [`/rooms/${BOX}`, `/rooms/${HALLWAY}`],
  ['/sign-in', '/sign-in/code'],
  ['/sign-in/google', '/sign-in/code'],
  ['/sign-in/code', '/passkey'],
  ['/sign-in', '/passkey'],
])('from %s forward to %s, and back', (earlier, later) => {
  expect(wayOf(home, earlier, later)).toBe('forward');
  expect(wayOf(home, later, earlier)).toBe('back');
});

it('has no way to a page the app does not know', () => {
  expect(wayOf(home, '/supplies', '/nowhere')).toBeUndefined();
  expect(wayOf(home, '/nowhere', '/supplies')).toBeUndefined();
});

it('has no way between the app and what stands outside it', () => {
  expect(wayOf(home, '/sign-in/code', '/supplies')).toBeUndefined();
  expect(wayOf(home, '/supplies', '/sign-in')).toBeUndefined();
});
