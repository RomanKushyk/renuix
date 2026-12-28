// The live check of the ops API (docs/reference/DEPLOYMENT.md, §5): what PGlite cannot show, two
// batches at once on Aurora DSQL above all. Each run leaves two test homes behind.
//   node infra/scripts/api-check.ts <address> <email>
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { call, email, expect, readCode, report } from './client.ts';

const start = await call('POST', '/auth/code/start', { email });
expect('a code is sent', start, 200);
const { challenge } = start.body;
const signedIn = await call('POST', '/auth/code/verify', {
  email,
  challenge,
  code: await readCode(),
});
expect('the code signs in', signedIn, 200);

const MINUTE = 60_000;
const homeId = randomUUID();
let count = 0;
const op = (body: object, at = Date.now()) => {
  const counter = (count++).toString(16).toUpperCase().padStart(4, '0');
  return {
    id: randomUUID(),
    stamp: `${new Date(at).toISOString()}-${counter}-00000000000000A1`,
    ...body,
  };
};
const create = (node: object, at?: number) => op({ op: 'node.create', node }, at);
const post = (ops: object[], home = homeId) => call('POST', '/mutations', { homeId: home, ops });
const errorsOf = (res: { body?: any }) => res.body.results.map((r: any) => r.error);
const nodes = async () => (await call('GET', `/homes/${homeId}/nodes`)).body.nodes;

const home = { id: homeId, name: 'Перевірка API', currency: 'UAH' };
const room = { id: randomUUID(), kind: 'room', parentId: homeId, name: 'Кухня' };
const filter = {
  id: randomUUID(),
  kind: 'consumable',
  parentId: room.id,
  name: 'Filter',
  interval: { value: 180, unit: 'days' },
  spareStock: 2,
};
const log = { id: randomUUID(), consumableId: filter.id, date: '2026-12-01', product: {} };
const hardWater = { id: randomUUID(), name: 'Hard water', factor: 0.7, scope: 'home' };
const setUp = [
  op({ op: 'home.create', home }),
  create(room),
  create(filter),
  op({ op: 'replacement.log', replacement: log }),
  op({ op: 'coefficient.create', coefficient: hardWater }),
];
const written = await post(setUp);
expect('a home, a room, a consumable, its history and a coefficient are written', written, 200);
report(
  'every op is applied',
  errorsOf(written).every((e: unknown) => e === undefined),
);

const readBack = async () => ({
  homes: (await call('GET', '/homes')).body.homes[homeId],
  nodes: await nodes(),
  replacements: (await call('GET', `/homes/${homeId}/replacements`)).body.replacements,
  coefficients: (await call('GET', `/homes/${homeId}/coefficients`)).body.coefficients,
});
const stored = await readBack();
report('the home reads back unchanged', isDeepStrictEqual(stored.homes.value, home));
report('the room reads back unchanged', isDeepStrictEqual(stored.nodes[room.id].value, room));
report('the consumable does', isDeepStrictEqual(stored.nodes[filter.id].value, filter));
report('its history does', isDeepStrictEqual(stored.replacements[log.id].value, log));
const { value: water } = stored.coefficients[hardWater.id];
report('the coefficient does', isDeepStrictEqual(water, hardWater));

const replayed = await post(setUp);
report('a replay answers the same', isDeepStrictEqual(replayed, written));
report('a replay changes nothing', isDeepStrictEqual(await readBack(), stored));

const place = () => ({ id: randomUUID(), kind: 'place', parentId: room.id, name: 'Shelf' });
const nested = await post([create({ ...place(), parentId: homeId })]);
report('bad nesting is refused', errorsOf(nested)[0] === 'nesting.itemNeedsRoom');
const ahead = await post([create(place(), Date.now() + 6 * MINUTE)]);
report('a stamp six minutes ahead is refused', errorsOf(ahead)[0] === 'op.stampAhead');
report('neither wrote anything', isDeepStrictEqual(await readBack(), stored));
const within = await post([create(place(), Date.now() + 4 * MINUTE)]);
report('one four minutes ahead is applied', errorsOf(within)[0] === undefined);
expect('a home of nobody', await post([create(room)], randomUUID()), 403, 'api.notAMember');
const another = randomUUID();
const asAnother = await call('GET', '/homes', undefined, another);
expect("a read in another person's name", asAnother, 403, 'auth.otherPerson');
const theirs = {
  homeId: another,
  ops: [op({ op: 'home.create', home: { ...home, id: another } })],
};
const sentAsAnother = await call('POST', '/mutations', theirs, another);
expect("a home in another person's name", sentAsAnother, 403, 'auth.otherPerson');
report('it is not stored', !(another in (await call('GET', '/homes')).body.homes));
const strangers = await call('GET', `/homes/${randomUUID()}/nodes`);
expect('reading a home of nobody', strangers, 403, 'api.notAMember');

// Each pair of moves makes a cycle only together, so exactly one of the two is refused.
for (let round = 1; round <= 5; round++) {
  const [a, b] = [place(), place()];
  await post([create(a), create(b)]);
  const moves = await Promise.all([
    post([op({ op: 'node.move', nodeId: a.id, parentId: b.id })]),
    post([op({ op: 'node.move', nodeId: b.id, parentId: a.id })]),
  ]);
  const errors = moves.map((m) => (m.status === 200 ? errorsOf(m)[0] : m.status));
  const ok = errors.includes(undefined) && errors.includes('nesting.ownDescendant');
  report(`two moves at once, round ${round}`, ok, errors.join(' / '));
}

// DSQL's own limit, met by small edits of large records; in a home of its own, for its size.
const big = randomUUID();
const bigRoom = { ...room, parentId: big };
await post(
  [op({ op: 'home.create', home: { ...home, id: big } }), create(bigRoom), create(filter)],
  big,
);
const notes = Array.from({ length: 150 }, () => ({
  ...log,
  id: randomUUID(),
  note: 'n'.repeat(60_000),
}));
const logNotes = notes.map((replacement) => op({ op: 'replacement.log', replacement }));
const edits = notes.map((n) =>
  op({ op: 'replacement.edit', replacementId: n.id, fields: { tookSpare: true } }),
);
const halves = (ops: object[]) => [ops.slice(0, 75), ops.slice(75)];
for (const part of halves(logNotes)) expect('75 long notes', await post(part, big), 200);
expect('150 edits of them at once', await post(edits, big), 413, 'api.batchTooLarge');
for (const part of halves(edits)) expect('75 edits of them', await post(part, big), 200);

expect('sign-out', await call('POST', '/auth/sign-out'), 204);
expect('the API after it', await call('GET', '/homes'), 401, 'auth.sessionExpired');
