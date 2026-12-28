// The live check of the relay (docs/reference/DEPLOYMENT.md, §5): a client with a software passkey.
//   node infra/scripts/auth-check.ts <address> <email>
// The code is typed in, or written to the file named by CODE_FILE. With LATE=1 it only checks that
// a code is refused past its ten minutes. UNLISTED names an address off dev's list, to check that it
// is refused: without a list it would be sent a code.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { call, email, expect, readCode, report, session } from './client.ts';
import { createPasskey } from './passkey.ts';

const { CODE_FILE, LATE, UNLISTED, RP_ID = 'dev.renuix.com' } = process.env;

const start = await call('POST', '/auth/code/start', { email });
expect('a code is sent', start, 200);
const { challenge } = start.body;
const code = await readCode();
if (LATE) {
  await wait(10.5 * 60_000);
  const late = await call('POST', '/auth/code/verify', { email, challenge, code });
  expect('the right code, too late', late, 401, 'auth.codeExpired');
  process.exit(0);
}
const wrong = code === '00000000' ? '11111111' : '00000000';
const refused = await call('POST', '/auth/code/verify', { email, challenge, code: wrong });
expect('a wrong code', refused, 401, 'auth.codeWrong');
expect('the code', await call('POST', '/auth/code/verify', { email, challenge, code }), 200);
const again = await call('POST', '/auth/code/verify', { email, challenge, code });
expect('the same code again', again, 401, 'auth.codeExpired');
expect('the session', await call('GET', '/auth/session'), 200);

const passkey = createPasskey(RP_ID);
const isToday = (key?: { name: string; addedAt: string }) =>
  key?.name === 'Bitwarden' && Math.abs(Date.now() - Date.parse(key.addedAt)) < 5 * 60_000;
const registering = await call('POST', '/auth/passkey/register/start');
expect('passkey registration starts', registering, 200);
const credential = passkey.register(registering.body.options);
const registered = await call('POST', '/auth/passkey/register/verify', { credential });
expect('the passkey is registered', registered, 204);
/** The rows of this passkey: the account may hold others, from earlier runs. */
const rows = async () => {
  const list = await call('GET', '/auth/passkeys');
  expect('the passkeys are listed', list, 200);
  return list.body.passkeys.filter((key: { id: string }) => key.id === passkey.id);
};
const [listed] = await rows();
report('under its provider, added today', isToday(listed), JSON.stringify(listed));

const copied = session.cookie;
expect('sign-out', await call('POST', '/auth/sign-out'), 204);
session.cookie = copied;
const after = await call('GET', '/auth/session');
expect('a cookie copied before the sign-out', after, 401, 'auth.sessionExpired');

const asks = await call('POST', '/auth/passkey/start', { email });
expect('passkey sign-in starts', asks, 200);
type Asked = { challenge: string; options: { challenge: string } };
const answer = ({ challenge, options }: Asked, from = email) =>
  call('POST', '/auth/passkey/verify', {
    email: from,
    challenge,
    credential: passkey.authenticate(options),
  });
expect('the passkey signs in', await answer(asks.body), 200);
expect('the session', await call('GET', '/auth/session'), 200);

// The sign-in has just checked the list against Cognito's: under another id there, the key would
// have lost its row, or have two.
const checked = await rows();
report('the same after a sign-in', checked.length === 1 && isToday(checked[0]), checked.length);
const gone = { id: passkey.id };
expect('the passkey is deleted', await call('POST', '/auth/passkey/delete', gone), 204);
report('from the list', (await rows()).length === 0);
const twice = await call('POST', '/auth/passkey/delete', gone);
expect('the same passkey again', twice, 404, 'auth.passkeyUnknown');
// With no passkey left Cognito refuses at the start, with others at the answer.
const { status, body } = await call('POST', '/auth/passkey/start', { email });
const refusedKey = status === 200 ? await answer(body) : { status, body };
expect('the deleted passkey', refusedKey, 401, 'auth.passkeyRefused');

// An address with no account gets either answer a real one gets, by chance but the same on every
// try (Auth), so several are asked, until one gets a made-up challenge.
const startAs = async (from: string) => {
  await wait(500); // The route's throttle is two a second.
  return call('POST', '/auth/passkey/start', { email: from });
};
// By the keys' ids: the order of a key's transports changes from one try to the next.
const told = ({ status, body }: Awaited<ReturnType<typeof call>>) =>
  [status, body.error, body.options?.allowCredentials.map((key: { id: string }) => key.id)].join();
let madeUp: Asked | undefined;
let unknown = '';
for (let tries = 0; !madeUp && tries < 30; tries++) {
  unknown = `${randomUUID()}@example.com`;
  const first = await startAs(unknown);
  const second = await startAs(unknown);
  if (first.status === 200 && first.body.options.challenge) madeUp = first.body;
  else expect('an address with no account', first, 401, 'auth.passkeyRefused');
  report('the same on a second try', told(first) === told(second), second.status);
}
if (!madeUp) throw new Error('no address with no account got a challenge');
expect('a made-up challenge', await answer(madeUp, unknown), 401, 'auth.passkeyRefused');
if (UNLISTED) {
  const like = await call('POST', '/auth/code/start', { email: UNLISTED });
  expect('an address off the list asks for a code', like, 200);
  const long = like.body.challenge.length;
  report('with a challenge as long as a real one', long === challenge.length, long);
  // Cognito's all begin alike, so one that does was Cognito's, and a code went with it.
  const made = !like.body.challenge.startsWith(challenge.slice(0, 5));
  report('that the relay made up', made);
  const guess = { email: UNLISTED, challenge: like.body.challenge, code: '12345678' };
  const off = await call('POST', '/auth/code/verify', guess);
  expect('and is refused any code', off, 401, 'auth.codeWrong');
}
if (CODE_FILE) {
  console.log('waiting for the session to be expired in the database');
  await readCode();
  const expired = await call('GET', '/auth/session');
  expect('an expired session', expired, 401, 'auth.sessionExpired');
}
