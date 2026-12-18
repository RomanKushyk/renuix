// The live check of the relay (docs/reference/DEPLOYMENT.md, §5): a client with a software passkey.
//   node infra/scripts/auth-check.ts <ApiUrl> <email>
// The code is typed in, or written to the file named by CODE_FILE. With LATE=1 it only checks that
// a code is refused past its ten minutes.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { createPasskey } from './passkey.ts';

const [api, email] = process.argv.slice(2);
const { CODE_FILE, LATE, RP_ID = 'dev.renuix.com' } = process.env;
let cookie = '';

const call = async (method: string, path: string, body?: object) => {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: { 'x-csrf': '1', 'content-type': 'application/json', cookie },
    body: body && JSON.stringify(body),
  });
  const set = res.headers.getSetCookie();
  if (set.length > 0) cookie = set[0].split(';')[0];
  const text = await res.text();
  // Every JWT, and Cognito's encrypted refresh token, opens with the base64 of `{"`.
  if (/eyJ[\w-]+\.[\w-]*\./.test(text + set.join())) throw new Error(`${path} answers a token`);
  for (const c of set) if (!/; HttpOnly/.test(c)) throw new Error(`${path}: a readable cookie`);
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
const expect = (
  what: string,
  res: { status: number; body?: any },
  status: number,
  key?: string,
) => {
  const ok = res.status === status && res.body?.error === key;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${res.status} ${res.body?.error ?? ''}`);
  if (!ok) process.exit(1);
};
const readCode = async () => {
  if (!CODE_FILE) {
    const line = createInterface({ input: process.stdin, output: process.stdout });
    const code = await line.question(`The code sent to ${email}: `);
    line.close();
    return code.trim();
  }
  while (!existsSync(CODE_FILE)) await wait(500);
  const code = readFileSync(CODE_FILE, 'utf8').trim();
  rmSync(CODE_FILE);
  return code;
};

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

const copied = cookie;
expect('sign-out', await call('POST', '/auth/sign-out'), 204);
cookie = copied;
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
