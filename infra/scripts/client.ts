// What the live checks share: a client of the deployed API that holds its session as a browser does.
//   node infra/scripts/<check>.ts <ApiUrl> <email>
// A code is typed in, or written to the file named by CODE_FILE.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { setTimeout as wait } from 'node:timers/promises';

export const [api, email] = process.argv.slice(2);
/** The session's cookie, and the one a Google sign-in holds until it is back. */
export const session = { cookie: '', flow: '' };

export const call = async (method: string, path: string, body?: object) => {
  const res = await fetch(`${api}${path}`, {
    method,
    headers: {
      'x-csrf': '1',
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
  for (const c of set) if (!/; HttpOnly/.test(c)) throw new Error(`${path}: a readable cookie`);
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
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
