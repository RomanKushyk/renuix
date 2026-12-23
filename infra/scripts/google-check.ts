// The live check of the Google sign-in (docs/reference/DEPLOYMENT.md, §5): that it and an emailed
// code open one account, and that it can register a passkey.
//   node infra/scripts/google-check.ts <address> <email>
// The browser's part is done by hand: open the URL, pick the account, and paste the address the
// browser ends on, which no page needs to answer. CALLBACK_FILE names a file to read it from. With
// ORIGIN=http://localhost:3482 the browser comes back to the dev server's address instead.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { ask, call, email, expect, readCode, report, session } from './client.ts';
import { createPasskey } from './passkey.ts';

const { CALLBACK_FILE, RP_ID = 'dev.renuix.com' } = process.env;
const readCallback = async () => {
  if (!CALLBACK_FILE) return ask('The address the browser ended on: ');
  while (!existsSync(CALLBACK_FILE)) await wait(500);
  const address = readFileSync(CALLBACK_FILE, 'utf8').trim();
  rmSync(CALLBACK_FILE);
  return address;
};

const start = await call('POST', '/auth/google/start');
expect('a Google sign-in starts', start, 200);
console.log(`Open and sign in as ${email}:\n${start.body.url}`);
const back = Object.fromEntries(new URL(await readCallback()).searchParams);
const { flow } = session;
const google = await call('POST', '/auth/google/verify', back);
expect('Google signs in', google, 200);
report('as the address asked for', google.body.email === email, google.body.email);
expect('the session', await call('GET', '/auth/session'), 200);

const passkey = createPasskey(RP_ID);
const registering = await call('POST', '/auth/passkey/register/start');
expect('passkey registration starts', registering, 200);
const credential = passkey.register(registering.body.options);
const registered = await call('POST', '/auth/passkey/register/verify', { credential });
expect('the passkey is registered', registered, 204);

session.flow = flow;
const again = await call('POST', '/auth/google/verify', back);
expect('the same Google code again', again, 401, 'auth.googleRefused');
session.flow = '';
const stray = await call('POST', '/auth/google/verify', back);
expect('a Google code without its flow', stray, 401, 'auth.googleRefused');
expect('sign-out', await call('POST', '/auth/sign-out'), 204);

const asked = await call('POST', '/auth/code/start', { email });
expect('a code is sent', asked, 200);
const { challenge } = asked.body;
const code = await call('POST', '/auth/code/verify', { email, challenge, code: await readCode() });
expect('the code signs in', code, 200);
report('to the same account', code.body.userId === google.body.userId, code.body.userId);
