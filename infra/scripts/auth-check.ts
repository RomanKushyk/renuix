// The live check of the relay (docs/reference/DEPLOYMENT.md, §5): a client with a software passkey.
//   node infra/scripts/auth-check.ts <ApiUrl> <email>
// The code is typed in, or written to the file named by CODE_FILE. With LATE=1 it only checks that
// a code is refused past its ten minutes.
import { setTimeout as wait } from 'node:timers/promises';
import { call, email, expect, readCode, session } from './client.ts';
import { createPasskey } from './passkey.ts';

const { CODE_FILE, LATE, RP_ID = 'dev.renuix.com' } = process.env;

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
const registering = await call('POST', '/auth/passkey/register/start');
expect('passkey registration starts', registering, 200);
const credential = passkey.register(registering.body.options);
const registered = await call('POST', '/auth/passkey/register/verify', { credential });
expect('the passkey is registered', registered, 204);

const copied = session.cookie;
expect('sign-out', await call('POST', '/auth/sign-out'), 204);
session.cookie = copied;
const after = await call('GET', '/auth/session');
expect('a cookie copied before the sign-out', after, 401, 'auth.sessionExpired');

const asks = await call('POST', '/auth/passkey/start', { email });
expect('passkey sign-in starts', asks, 200);
const assertion = {
  email,
  challenge: asks.body.challenge,
  credential: passkey.authenticate(asks.body.options),
};
expect('the passkey signs in', await call('POST', '/auth/passkey/verify', assertion), 200);
expect('the session', await call('GET', '/auth/session'), 200);
if (CODE_FILE) {
  console.log('waiting for the session to be expired in the database');
  await readCode();
  const expired = await call('GET', '/auth/session');
  expect('an expired session', expired, 401, 'auth.sessionExpired');
}
