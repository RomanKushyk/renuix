// What the live checks share: a client of the deployed API that holds its session as a browser does.
//   node infra/scripts/<check>.ts <address> <email>
// A code is typed in, or written to the file named by CODE_FILE. ORIGIN names another page's origin
// than the address itself.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';

export const [api, email] = process.argv.slice(2);
const { ORIGIN = new URL(api).origin } = process.env;
/** The session's cookie, and the one a Google sign-in holds until it is back. */
export const session = { cookie: '', flow: '' };
/** Who the last sign-in was of: a request to the home's API names them (Auth). */
let person = '';

export const call = async (method: string, path: string, body?: object, as = person) => {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'x-csrf': '1',
      'renuix-person': as,
      origin: ORIGIN,
      'content-type': 'application/json',
      cookie: [session.cookie, session.flow].filter(Boolean).join('; '),
    },
    body: body && JSON.stringify(body),
  });
  const set = res.headers.getSetCookie();
  for (const c of set) {
    session[c.startsWith('__Host-Http-session=') ? 'cookie' : 'flow'] = c.split(';')[0];
  }
  const text = await res.text();
  // Every JWT, and Cognito's encrypted refresh token, opens with the base64 of `{"`.
  if (/eyJ[\w-]+\.[\w-]*\./.test(text + set.join())) throw new Error(`${path} answers a token`);
  // Without these, or with a domain, a browser drops a cookie of this name or lets a script read it.
  for (const c of set) {
    const parts = c.split('; ');
    const kept = ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict'].every((p) =>
      parts.includes(p),
    );
    if (!kept || /; domain=/i.test(c))
      throw new Error(`${path}: a cookie a browser would not hold`);
  }
  const answer = text ? JSON.parse(text) : undefined;
  if (answer?.userId) person = answer.userId;
  return { status: res.status, body: answer };
};

export const report = (what: string, ok: boolean, detail: string | number = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${detail}`);
  if (!ok) process.exit(1);
};
export const expect = (
  what: string,
  res: { status: number; body?: any },
  status: number,
  key?: string,
) => {
  const ok = res.status === status && res.body?.error === key;
  report(what, ok, `${res.status} ${res.body?.error ?? ''}`);
};

export const ask = async (question: string) => {
  const line = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await line.question(question);
  line.close();
  return answer.trim();
};

export const readCode = async () => {
  const { CODE_FILE } = process.env;
  if (!CODE_FILE) return ask(`The code sent to ${email}: `);
  while (!existsSync(CODE_FILE)) await wait(500);
  const code = readFileSync(CODE_FILE, 'utf8').trim();
  rmSync(CODE_FILE);
  return code;
};
