import { PGlite } from '@electric-sql/pglite';
import { DrizzleQueryError } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { allowListOf } from './allow-list';
import { createRelay, secretOf, type IdentityClient } from './auth';
import type { LimitDb } from './code-limits';
import type { ApiEvent, ApiResult } from './http';
import { applyMigrations, type MigrationDb } from './migrate';
import type { PasskeyDb } from './passkeys';
import { codeLimits, passkeys, sessions } from './schema';
import { seal, unseal } from './seal';
import type { SessionDb } from './sessions';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Shaped like Cognito's: a UUID whose variant bits are not RFC 9562's.
const SUB = '00000000-0000-7000-0000-000000000001';
const EMAIL = 'olena@example.com';
// The web app's two addresses on dev.
const DEPLOYED = 'https://dev.renuix.com';
const LOCAL = 'http://localhost:3482';
const jwt = (claims: object) =>
  `eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.c2lnbmF0dXJl`;
const TOKENS = {
  AccessToken: jwt({ sub: SUB, token_use: 'access' }),
  IdToken: jwt({ sub: SUB, email: EMAIL, email_verified: true }),
  RefreshToken: 'cognito-refresh-token',
  ExpiresIn: 3600,
};
const refusal = (name: string, message = name) => Object.assign(new Error(message), { name });

type Input = Record<string, unknown>;
type Answers = Record<string, (input: Input, options?: { abortSignal?: AbortSignal }) => unknown>;
type Held = { CredentialId: string; FriendlyCredentialName: string; CreatedAt: Date };

/** The keys Cognito holds, by the access token that reaches them. */
let held: Record<string, Held[]>;
const holds = (token: string, id: string) =>
  void (held[token] ??= []).push({
    CredentialId: id,
    FriendlyCredentialName: 'Roaming passkey',
    CreatedAt: new Date(clock),
  });

/** The accounts the pool holds: the ones asked about are found, the ones created are added. */
let known: Set<string>;

/** Cognito as the throwaway pool answered it, one function per command. */
const answering = (): Answers => ({
  DescribeUserPoolClientCommand: () => ({ UserPoolClient: { ClientSecret: 'secret' } }),
  AdminGetUserCommand: (input) => {
    if (!known.has(input.Username as string)) throw refusal('UserNotFoundException');
    return { Username: input.Username };
  },
  AdminCreateUserCommand: (input) => {
    if (known.has(input.Username as string)) throw refusal('UsernameExistsException');
    known.add(input.Username as string);
    return {};
  },
  InitiateAuthCommand: (input) => {
    const { PREFERRED_CHALLENGE } = input.AuthParameters as Record<string, string>;
    return {
      ChallengeName: PREFERRED_CHALLENGE,
      Session: 'cognito-challenge',
      AvailableChallenges: ['EMAIL_OTP'],
      ChallengeParameters: { CREDENTIAL_REQUEST_OPTIONS: '{"challenge":"abc"}' },
    };
  },
  RespondToAuthChallengeCommand: () => ({ AuthenticationResult: TOKENS }),
  StartWebAuthnRegistrationCommand: () => ({ CredentialCreationOptions: { challenge: 'def' } }),
  CompleteWebAuthnRegistrationCommand: (input) => {
    holds(input.AccessToken as string, (input.Credential as { id: string }).id);
    return {};
  },
  ListWebAuthnCredentialsCommand: (input) => ({
    Credentials: [...(held[input.AccessToken as string] ?? [])],
  }),
  DeleteWebAuthnCredentialCommand: (input) => {
    const own = held[input.AccessToken as string] ?? [];
    const at = own.findIndex((key) => key.CredentialId === input.CredentialId);
    if (at < 0) throw refusal('ResourceNotFoundException');
    own.splice(at, 1);
    return {};
  },
});

const inner = drizzle(new PGlite());
let answers: Answers;
let asked: [string, Input][];
let clock: number;
let redeemed: [string, RequestInit][];
let tokenEndpoint: () => Response;
const idp = {
  send: async (command: { input: Input }, options?: { abortSignal?: AbortSignal }) => {
    const { name } = command.constructor;
    asked.push([name, command.input]);
    return answers[name](command.input, options);
  },
} as unknown as IdentityClient;

const relayOf = (list: string | undefined) =>
  createRelay({
    idp,
    db: inner as unknown as SessionDb & PasskeyDb & LimitDb,
    pool: 'eu-north-1_pool',
    client: 'client',
    secret: async () => 'secret',
    now: () => clock,
    domain: 'auth.dev.renuix.com',
    callbacks: [`${DEPLOYED}/sign-in/google`, `${LOCAL}/sign-in/google`],
    allowed: allowListOf(list),
    fetch: async (url, init) => {
      redeemed.push([String(url), init!]);
      return tokenEndpoint();
    },
  });
// No list, as in production. A test about a list swaps its own in; beforeEach puts this one back.
let relay = relayOf(undefined);

const callFrom = (
  origin: string | undefined,
  routeKey: string,
  body?: unknown,
  cookies: string[] = [],
  agent?: string,
) =>
  relay({
    routeKey,
    headers: { 'x-csrf': '1', 'user-agent': agent, origin },
    cookies,
    body: body === undefined ? undefined : JSON.stringify(body),
  } satisfies ApiEvent);
const call = (routeKey: string, body?: unknown, cookies?: string[], agent?: string) =>
  callFrom(DEPLOYED, routeKey, body, cookies, agent);
const signIn = async () => {
  const res = await call('POST /auth/code/verify', CODE);
  return [res.cookies![0].split(';')[0]];
};
/** A Google sign-in up to Cognito's redirect back: the URL it left for and the flow's cookie. */
const leaveForGoogle = async (origin = DEPLOYED) => {
  const start = await callFrom(origin, 'POST /auth/google/start');
  const url = new URL(JSON.parse(start.body!).url);
  const flow = start.cookies![0].split(';')[0];
  return { start, url, flow, state: url.searchParams.get('state')! };
};
const keyOf = (res: { body?: string }) => JSON.parse(res.body ?? '{}').error;

/** A whole sign-in by one way, for an address as typed: the answer to its last request. */
const signInBy = {
  'a code': async (address: string) => {
    const started = await call('POST /auth/code/start', { email: address });
    const { challenge } = JSON.parse(started.body!);
    return call('POST /auth/code/verify', { email: address, challenge, code: '12345678' });
  },
  'a passkey': async (address: string) => {
    const started = await call('POST /auth/passkey/start', { email: address });
    const { challenge } = JSON.parse(started.body!);
    const credential = { id: 'key' };
    return call('POST /auth/passkey/verify', { email: address, challenge, credential });
  },
  Google: async (address: string) => {
    tokenEndpoint = () =>
      Response.json({
        access_token: TOKENS.AccessToken,
        id_token: jwt({ sub: SUB, email: address, email_verified: true }),
      });
    const { flow, state } = await leaveForGoogle();
    return call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]);
  },
};
const WAYS = Object.keys(signInBy) as (keyof typeof signInBy)[];
/** What each way ends in for an address that may not sign in: a refusal that says nothing of why. */
const REFUSED = [
  ['a code', 'auth.codeWrong'],
  ['a passkey', 'auth.passkeyRefused'],
  ['Google', 'auth.googleRefused'],
] as const;

// The client holds the code's challenge sealed.
const SEALED = ['secret', `renuix code challenge ${EMAIL}`] as const;
const sealed = (challenge: string) => seal(...SEALED, challenge.padEnd(2048));
const openedIn = (res: ApiResult) => unseal(...SEALED, JSON.parse(res.body!).challenge).trimEnd();
const CODE = { email: EMAIL, challenge: sealed('cognito-challenge'), code: '12345678' };
const ASSERTION = { email: EMAIL, challenge: 'cognito-challenge', credential: { id: 'key' } };

beforeAll(() => applyMigrations(inner as unknown as MigrationDb, FOLDER));
beforeEach(async () => {
  relay = relayOf(undefined);
  known = new Set();
  answers = answering();
  asked = [];
  held = {};
  clock = Date.parse('2026-12-18T10:00:00.000Z');
  redeemed = [];
  tokenEndpoint = () =>
    Response.json({
      access_token: TOKENS.AccessToken,
      id_token: TOKENS.IdToken,
      refresh_token: TOKENS.RefreshToken,
    });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await inner.delete(sessions);
  await inner.delete(codeLimits);
});

describe('the email code', () => {
  it('is sent to a new address and to a known one with the same answer', async () => {
    const fresh = await call('POST /auth/code/start', { email: ' Olena@Example.com ' });
    expect(fresh.statusCode).toBe(200);
    expect(openedIn(fresh)).toBe('cognito-challenge');
    expect(asked.find(([name]) => name === 'AdminCreateUserCommand')?.[1]).toMatchObject({
      Username: EMAIL,
      // Cognito's own invitation would be a second message.
      MessageAction: 'SUPPRESS',
    });

    const again = await call('POST /auth/code/start', { email: EMAIL });
    expect({ ...again, body: openedIn(again) }).toEqual({ ...fresh, body: openedIn(fresh) });

    // Another request made the account in between.
    answers.AdminGetUserCommand = () => {
      throw refusal('UserNotFoundException');
    };
    expect(openedIn(await call('POST /auth/code/start', { email: EMAIL }))).toBe(openedIn(fresh));
  });

  it('signs in with a session cookie no script can read', async () => {
    const res = await call('POST /auth/code/verify', CODE);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!)).toEqual({
      userId: SUB,
      email: EMAIL,
      expiresAt: new Date(clock + 90 * DAY).toISOString(),
    });
    expect(res.cookies).toHaveLength(1);
    expect(res.cookies![0]).toMatch(/^__Host-Http-session=[\w-]{43}; /);
    for (const part of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', 'Max-Age=31536000']) {
      expect(res.cookies![0].split('; ')).toContain(part);
    }
  });

  // Names and messages as the pool gave them.
  it.each([
    ['CodeMismatchException', 'Invalid code or auth state for the user.', 401, 'auth.codeWrong'],
    [
      'NotAuthorizedException',
      'Invalid session for the user, session can only be used once.',
      401,
      'auth.codeExpired',
    ],
    [
      'NotAuthorizedException',
      'Invalid session for the user, session is expired.',
      401,
      'auth.codeExpired',
    ],
    ['ExpiredCodeException', 'Expired', 401, 'auth.codeExpired'],
    [
      'NotAuthorizedException',
      'Too many invalid credentials attempts. User temporarily locked. Please try again after few seconds.',
      429,
      'auth.tooManyAttempts',
    ],
    ['TooManyRequestsException', 'Rate exceeded', 429, 'auth.tooManyAttempts'],
    [
      'InvalidParameterException',
      "1 validation error detected: Value at 'session' failed to satisfy constraint: Member must have length greater than or equal to 20",
      400,
      'auth.requestInvalid',
    ],
  ])('refused as %s (%s) answers %i %s', async (name, message, status, key) => {
    answers.RespondToAuthChallengeCommand = () => {
      throw refusal(name, message);
    };
    const res = await call('POST /auth/code/verify', CODE);
    expect([res.statusCode, keyOf(res)]).toEqual([status, key]);
    expect(res.cookies).toBeUndefined();
    expect(await inner.select().from(sessions)).toEqual([]);
  });
});

describe('a passkey', () => {
  it('is registered by a signed-in user and then signs in', async () => {
    const cookie = await signIn();
    const start = await call('POST /auth/passkey/register/start', undefined, cookie);
    expect(JSON.parse(start.body!)).toEqual({ options: { challenge: 'def' } });
    const credential = { id: 'key' };
    const done = await call('POST /auth/passkey/register/verify', { credential }, cookie);
    expect(done.statusCode).toBe(204);
    expect(asked.at(-1)).toEqual([
      'CompleteWebAuthnRegistrationCommand',
      { AccessToken: TOKENS.AccessToken, Credential: credential },
    ]);

    const asks = await call('POST /auth/passkey/start', { email: EMAIL });
    expect(JSON.parse(asks.body!)).toEqual({
      challenge: 'cognito-challenge',
      options: { challenge: 'abc' },
    });
    const back = await call('POST /auth/passkey/verify', ASSERTION);
    expect(back.statusCode).toBe(200);
    expect(back.cookies).toHaveLength(1);
  });

  it('is refused for an account that has none, or for a key Cognito does not know', async () => {
    answers.InitiateAuthCommand = () => ({ ChallengeName: 'SELECT_CHALLENGE', Session: 's' });
    const none = await call('POST /auth/passkey/start', { email: EMAIL });
    answers.RespondToAuthChallengeCommand = () => {
      throw refusal('NotAuthorizedException', 'Credential does not exist');
    };
    const unknown = await call('POST /auth/passkey/verify', ASSERTION);
    for (const res of [none, unknown]) {
      expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.passkeyRefused']);
    }
  });

  it('is refused alike for an address with no account that Cognito says has a password to reset', async () => {
    answers.InitiateAuthCommand = () => {
      throw refusal('PasswordResetRequiredException', 'Password reset required for the user');
    };
    const res = await call('POST /auth/passkey/start', { email: EMAIL });
    expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.passkeyRefused']);
  });

  it('is not registered without a session, nor on a sign-in too old for Cognito', async () => {
    const without = await call('POST /auth/passkey/register/start');
    expect([without.statusCode, keyOf(without)]).toEqual([401, 'auth.sessionExpired']);

    const cookie = await signIn();
    answers.StartWebAuthnRegistrationCommand = () => {
      throw refusal('NotAuthorizedException', 'Access Token has expired');
    };
    const old = await call('POST /auth/passkey/register/start', undefined, cookie);
    expect([old.statusCode, keyOf(old)]).toEqual([403, 'auth.signInAgain']);

    clock += 2 * DAY;
    await call('GET /auth/session', undefined, cookie);
    const dropped = await call('POST /auth/passkey/register/start', undefined, cookie);
    expect([dropped.statusCode, keyOf(dropped)]).toEqual([403, 'auth.signInAgain']);
  });
});

describe('the list of passkeys', () => {
  beforeEach(async () => void (await inner.delete(passkeys)));

  const GOOGLE = 'ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4';
  const ZEROS = '00000000-0000-0000-0000-000000000000';
  const UNKNOWN = '12345678-1234-4234-8234-123456789012';
  const IPHONE =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';

  /** What a browser's `toJSON` gives: the AAGUID follows 37 bytes of authenticator data. */
  const credentialOf = (id: string, aaguid: string) => {
    const model = Buffer.from(aaguid.replaceAll('-', ''), 'hex');
    const data = Buffer.concat([Buffer.alloc(37), model, Buffer.from([0, 3]), Buffer.from('key')]);
    return { id, response: { authenticatorData: data.toString('base64url') } };
  };
  const register = (cookie: string[], id: string, aaguid = GOOGLE, agent?: string) => {
    const body = { credential: credentialOf(id, aaguid) };
    return call('POST /auth/passkey/register/verify', body, cookie, agent);
  };
  const listed = async (cookie: string[]) => {
    const res = await call('GET /auth/passkeys', undefined, cookie);
    expect(res.statusCode).toBe(200);
    return JSON.parse(res.body!).passkeys as { id: string; name: string | null; addedAt: string }[];
  };
  const idsIn = async (cookie: string[]) => (await listed(cookie)).map((key) => key.id);
  const remove = (cookie: string[], id: string) =>
    call('POST /auth/passkey/delete', { id }, cookie);
  const expired = () => {
    throw refusal('NotAuthorizedException', 'Access Token has expired');
  };

  // R-AUTH-1.
  it('gives a key its name and the date it was added, however old the sign-in', async () => {
    const cookie = await signIn();
    expect((await register(cookie, 'first')).statusCode).toBe(204);
    const added = new Date(clock).toISOString();
    const first = { id: 'first', name: 'Google Password Manager', addedAt: added };
    expect(await listed(cookie)).toEqual([first]);

    clock += 2 * HOUR;
    answers.ListWebAuthnCredentialsCommand = expired;
    expect(await listed(cookie)).toEqual([first]);
    // Past the day the session is extended and the token erased.
    clock += 2 * DAY;
    await call('GET /auth/session', undefined, cookie);
    expect(await listed(cookie)).toEqual([first]);
  });

  it('gives the oldest first', async () => {
    const cookie = await signIn();
    // Written newest first, so the order is asked for and not the one they were written in.
    for (const id of ['newest', 'middle', 'oldest']) {
      await register(cookie, id);
      clock -= 1000;
    }
    expect(await idsIn(cookie)).toEqual(['oldest', 'middle', 'newest']);
  });

  it.each<[string, string, string | undefined, string | null]>([
    ['its provider', GOOGLE, IPHONE, 'Google Password Manager'],
    ['the device when it names no provider', ZEROS, IPHONE, 'iPhone'],
    ['the device when its provider is not known', UNKNOWN, IPHONE, 'iPhone'],
    ['nothing when neither is known', ZEROS, 'curl/8.17.0', null],
    ['nothing when the client does not say what it is', ZEROS, undefined, null],
  ])('names a key after %s', async (_, aaguid, agent, name) => {
    const cookie = await signIn();
    await register(cookie, 'key', aaguid, agent);
    expect((await listed(cookie))[0].name).toBe(name);
  });

  it.each([
    ['(iPad; CPU OS 18_7 like Mac OS X)', 'iPad'],
    ['(Linux; Android 10; K)', 'Android'],
    ['(X11; CrOS x86_64 14541.0.0)', 'ChromeOS'],
    ['(Windows NT 10.0; Win64; x64)', 'Windows'],
    ['(Macintosh; Intel Mac OS X 10_15_7)', 'Mac'],
    ['(X11; Linux x86_64; rv:145.0)', 'Linux'],
  ])('knows the device of %s', async (system, name) => {
    const cookie = await signIn();
    await register(cookie, 'key', ZEROS, `Mozilla/5.0 ${system}`);
    expect((await listed(cookie))[0].name).toBe(name);
  });

  it.each([
    ['none', undefined],
    ['too little', { authenticatorData: 'AAAA' }],
    ['something else', { authenticatorData: 7 }],
  ])('takes a key whose client sends %s of the authenticator data', async (_, response) => {
    const cookie = await signIn();
    const body = { credential: { id: 'key', response } };
    const res = await call('POST /auth/passkey/register/verify', body, cookie, IPHONE);
    expect(res.statusCode).toBe(204);
    expect((await listed(cookie))[0].name).toBe('iPhone');
  });

  it("matches Cognito's after a sign-in", async () => {
    const cookie = await signIn();
    await register(cookie, 'kept');
    clock += 1000;
    await register(cookie, 'gone');
    held[TOKENS.AccessToken].pop();
    clock += HOUR;
    holds(TOKENS.AccessToken, 'elsewhere');
    expect(await idsIn(cookie)).toEqual(['kept', 'gone']);

    const [kept, elsewhere, ...rest] = await listed(await signIn());
    expect(kept).toMatchObject({ id: 'kept', name: 'Google Password Manager' });
    // Cognito says neither the provider nor the device, and its own name is English prose.
    const addedAt = new Date(clock).toISOString();
    expect(elsewhere).toEqual({ id: 'elsewhere', name: null, addedAt });
    expect(rest).toEqual([]);
    // As many as Cognito keeps for one person: a second page would be taken for keys that are gone.
    const checks = asked.filter(([name]) => name === 'ListWebAuthnCredentialsCommand');
    expect(checks.at(-1)?.[1]).toMatchObject({ MaxResults: 20 });
  });

  it('costs no sign-in when Cognito does not give its list, and stays as it was', async () => {
    const cookie = await signIn();
    await register(cookie, 'key');
    answers.ListWebAuthnCredentialsCommand = () => {
      throw refusal('InternalErrorException');
    };
    expect(await idsIn(await signIn())).toEqual(['key']);
  });

  // Past the function's own timeout the code would be spent and no cookie given.
  it('costs no sign-in when Cognito never answers', async () => {
    const { timeout } = AbortSignal;
    const limit = vi.spyOn(AbortSignal, 'timeout');
    limit.mockImplementation(() => timeout.call(AbortSignal, 10));
    answers.ListWebAuthnCredentialsCommand = (_, options) =>
      new Promise((_, reject) => {
        options?.abortSignal?.addEventListener('abort', () => reject(refusal('AbortError')));
      });
    const res = await call('POST /auth/code/verify', CODE);
    // The function has ten seconds for the whole sign-in.
    expect(limit).toHaveBeenCalledWith(2000);
    limit.mockRestore();
    expect(res.statusCode).toBe(200);
    expect(res.cookies).toHaveLength(1);
  });

  it('takes a key it could not list, and lists it after the next sign-in', async () => {
    const cookie = await signIn();
    const insert = vi.spyOn(inner, 'insert').mockImplementationOnce(() => {
      throw new Error('no disk');
    });
    expect((await register(cookie, 'key')).statusCode).toBe(204);
    insert.mockRestore();
    expect(await listed(cookie)).toEqual([]);
    expect(await idsIn(await signIn())).toEqual(['key']);
  });

  // Only `GET /auth/session` moves the session's end, so an app calls it whenever it opens (Auth).
  it('does not extend the session it is read with', async () => {
    const cookie = await signIn();
    const [before] = await inner.select().from(sessions);
    clock += 2 * DAY;
    await listed(cookie);
    expect(await inner.select().from(sessions)).toEqual([before]);
  });

  it('keeps a key registered while a sign-in was checking the list', async () => {
    const cookie = await signIn();
    const list = answers.ListWebAuthnCredentialsCommand;
    answers.ListWebAuthnCredentialsCommand = async (input) => {
      const before = list(input);
      await register(cookie, 'meanwhile');
      return before;
    };
    await signIn();
    expect(await idsIn(cookie)).toEqual(['meanwhile']);
  });

  it('names a key that a sign-in listed before its registration was written', async () => {
    const cookie = await signIn();
    const complete = answers.CompleteWebAuthnRegistrationCommand;
    answers.CompleteWebAuthnRegistrationCommand = async (input) => {
      complete(input);
      await signIn();
      return {};
    };
    await register(cookie, 'key');
    const keys = await listed(cookie);
    expect(keys.map((key) => key.name)).toEqual(['Google Password Manager']);
  });

  it('loses a deleted key, and so does Cognito', async () => {
    const cookie = await signIn();
    await register(cookie, 'lost');
    await register(cookie, 'kept');
    expect((await remove(cookie, 'lost')).statusCode).toBe(204);
    expect(await idsIn(cookie)).toEqual(['kept']);
    expect(held[TOKENS.AccessToken].map((key) => key.CredentialId)).toEqual(['kept']);
  });

  it('loses a key Cognito no longer has, so a delete that stopped half-way can be repeated', async () => {
    const cookie = await signIn();
    await register(cookie, 'key');
    held = {};
    expect((await remove(cookie, 'key')).statusCode).toBe(204);
    expect(await listed(cookie)).toEqual([]);
  });

  it('keeps a key whose delete Cognito refused, or that comes too long after the sign-in', async () => {
    const cookie = await signIn();
    await register(cookie, 'key');
    answers.DeleteWebAuthnCredentialCommand = () => {
      throw refusal('InternalErrorException');
    };
    const fault = await remove(cookie, 'key');
    expect([fault.statusCode, keyOf(fault)]).toEqual([500, 'auth.unavailable']);
    answers.DeleteWebAuthnCredentialCommand = expired;
    const old = await remove(cookie, 'key');
    expect([old.statusCode, keyOf(old)]).toEqual([403, 'auth.signInAgain']);
    clock += 2 * DAY;
    await call('GET /auth/session', undefined, cookie);
    const dropped = await remove(cookie, 'key');
    expect([dropped.statusCode, keyOf(dropped)]).toEqual([403, 'auth.signInAgain']);
    expect(await idsIn(cookie)).toEqual(['key']);
  });

  it("neither shows nor deletes another person's key", async () => {
    const mine = await signIn();
    await register(mine, 'mine');
    const AccessToken = jwt({ sub: SUB.replace(/1$/, '2'), token_use: 'access' });
    answers.RespondToAuthChallengeCommand = () => ({ AuthenticationResult: { AccessToken } });
    const theirs = await signIn();
    expect(await listed(theirs)).toEqual([]);

    asked = [];
    for (const id of ['mine', 'never']) {
      const res = await remove(theirs, id);
      expect([res.statusCode, keyOf(res)]).toEqual([404, 'auth.passkeyUnknown']);
    }
    expect(asked).toEqual([]);
    expect(await idsIn(mine)).toEqual(['mine']);
  });

  it('is nobody’s without a session', async () => {
    for (const res of [await call('GET /auth/passkeys'), await remove([], 'key')]) {
      expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.sessionExpired']);
    }
  });
});

describe('a Google sign-in', () => {
  it('leaves for Google by way of Cognito, bound to the client that began it', async () => {
    const { start, url } = await leaveForGoogle();
    expect(start.statusCode).toBe(200);
    expect(url.origin + url.pathname).toBe('https://auth.dev.renuix.com/oauth2/authorize');
    const { state, code_challenge, ...sent } = Object.fromEntries(url.searchParams);
    expect(sent).toEqual({
      response_type: 'code',
      client_id: 'client',
      redirect_uri: 'https://dev.renuix.com/sign-in/google',
      identity_provider: 'Google',
      scope: 'openid email aws.cognito.signin.user.admin',
      prompt: 'select_account',
      code_challenge_method: 'S256',
    });
    for (const value of [state, code_challenge]) expect(value).toMatch(/^[\w-]{43}$/);
    expect(start.cookies).toHaveLength(1);
    expect(start.cookies![0]).toMatch(/^__Host-Http-google=[\w-]{43}\.[\w-]{43}; /);
    for (const part of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', 'Max-Age=900']) {
      expect(start.cookies![0].split('; ')).toContain(part);
    }
    // The verifier is the cookie's alone: the page is told no more than the URL.
    expect(start.body).not.toContain(start.cookies![0].split(/[.;]/)[1]);
  });

  it('signs in as any sign-in does, with the code and the verifier only this client has', async () => {
    const { url, flow, state } = await leaveForGoogle();
    const res = await call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!)).toEqual({
      userId: SUB,
      email: EMAIL,
      expiresAt: new Date(clock + 90 * DAY).toISOString(),
    });
    expect(res.cookies![0]).toMatch(/^__Host-Http-session=[\w-]{43}; /);
    expect(res.cookies![1]).toMatch(/^__Host-Http-google=; .*Max-Age=0/);

    const [[endpoint, init]] = redeemed;
    expect(endpoint).toBe('https://auth.dev.renuix.com/oauth2/token');
    expect(new Headers(init.headers).get('authorization')).toBe(`Basic ${btoa('client:secret')}`);
    const { code_verifier, ...form } = Object.fromEntries(init.body as URLSearchParams);
    expect(form).toEqual({
      grant_type: 'authorization_code',
      client_id: 'client',
      code: 'the-code',
      redirect_uri: 'https://dev.renuix.com/sign-in/google',
    });
    expect(createHash('sha256').update(code_verifier).digest('base64url')).toBe(
      url.searchParams.get('code_challenge'),
    );
  });

  it.each([DEPLOYED, LOCAL])('begun on %s returns there', async (origin) => {
    const { url, flow, state } = await leaveForGoogle(origin);
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/sign-in/google`);
    const body = { state, code: 'the-code' };
    const res = await callFrom(origin, 'POST /auth/google/verify', body, [flow]);
    expect(res.statusCode).toBe(200);
    // Cognito refuses a code redeemed with another address than it was sent to.
    const form = redeemed[0][1].body as URLSearchParams;
    expect(form.get('redirect_uri')).toBe(`${origin}/sign-in/google`);
  });

  it.each([
    'https://example.com',
    'https://dev.renuix.com.example.com',
    'http://dev.renuix.com',
    'http://localhost:3481',
    'null',
    undefined,
  ])('from %s is refused at either end', async (origin) => {
    const start = await callFrom(origin, 'POST /auth/google/start');
    expect([start.statusCode, keyOf(start)]).toEqual([400, 'auth.requestInvalid']);
    expect(start.cookies).toBeUndefined();

    const { flow, state } = await leaveForGoogle();
    const body = { state, code: 'the-code' };
    const verify = await callFrom(origin, 'POST /auth/google/verify', body, [flow]);
    expect([verify.statusCode, keyOf(verify)]).toEqual([400, 'auth.requestInvalid']);
    expect(redeemed).toEqual([]);
  });

  it('is refused for a flow this client did not begin, and redeems nothing', async () => {
    const { flow, state } = await leaveForGoogle();
    const other = await leaveForGoogle();
    for (const [sent, cookies] of [
      [other.state, [flow]],
      [state, []],
    ] as const) {
      const body = { state: sent, code: 'the-code' };
      const res = await call('POST /auth/google/verify', body, [...cookies]);
      expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.googleRefused']);
    }
    expect(redeemed).toEqual([]);
  });

  // `PreSignUp failed with error <message>.` is how Cognito passes the trigger's message on.
  it.each([
    [
      'invalid_request',
      'PreSignUp failed with error auth.emailUnverified.',
      403,
      'emailUnverified',
    ],
    ['invalid_request', 'PreSignUp failed with error auth.unavailable.', 500, 'unavailable'],
    // The trigger's refusal of an address off dev's list.
    ['invalid_request', 'PreSignUp failed with error auth.googleRefused.', 401, 'googleRefused'],
    ['access_denied', undefined, 401, 'googleRefused'],
  ])('that came back as %s (%s) answers %i auth.%s', async (error, description, status, key) => {
    // AWS's examples of this redirect carry no state.
    const body = { error, error_description: description };
    const res = await call('POST /auth/google/verify', body);
    expect([res.statusCode, keyOf(res)]).toEqual([status, `auth.${key}`]);
    expect(redeemed).toEqual([]);
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  // The trigger runs once for an account; Google's word can change after it.
  it('is refused for an address Google no longer reports as verified', async () => {
    tokenEndpoint = () =>
      Response.json({
        access_token: TOKENS.AccessToken,
        id_token: jwt({ sub: SUB, email: EMAIL, email_verified: false }),
      });
    const { flow, state } = await leaveForGoogle();
    const res = await call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]);
    expect([res.statusCode, keyOf(res)]).toEqual([403, 'auth.emailUnverified']);
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  // Every failure at Google is `invalid_request`; only the description tells them apart.
  it('logs why it came back without a code, and not who it was', async () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error_description = `Google Error - 401 invalid_client for google_1076915035 ${EMAIL}`;
    await call('POST /auth/google/verify', { error: 'invalid_request', error_description });
    const text = inspect(logged.mock.calls);
    logged.mockRestore();
    expect(text).toContain('Google Error - 401 invalid_client');
    for (const who of ['1076915035', EMAIL]) expect(text).not.toContain(who);
  });

  // Anyone may send one, and a pattern run over the whole of it would hold the function for seconds.
  it('is refused at once however much it says', async () => {
    const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const long = 'a'.repeat(100_000);
    const asked = performance.now();
    const res = await call('POST /auth/google/verify', { error: 'x', error_description: long });
    const took = performance.now() - asked;
    const text = inspect(logged.mock.calls, { maxStringLength: null });
    logged.mockRestore();
    expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.googleRefused']);
    expect(took).toBeLessThan(1_000);
    expect(text.length).toBeLessThan(500);
  }, 30_000);

  it('is refused for a code already spent, but a misconfigured client is a fault', async () => {
    for (const [error, status, key] of [
      ['invalid_grant', 401, 'auth.googleRefused'],
      ['invalid_client', 500, 'auth.unavailable'],
    ] as const) {
      tokenEndpoint = () => Response.json({ error }, { status: 400 });
      const { flow, state } = await leaveForGoogle();
      const res = await call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]);
      expect([res.statusCode, keyOf(res)]).toEqual([status, key]);
      expect(res.cookies).toBeUndefined();
    }
  });
});

// R-AUTH-1: dev lets in only the addresses on its list, whichever way they come.
describe('an address off the list', () => {
  const STRANGER = 'stranger@example.com';

  beforeEach(() => {
    relay = relayOf(`someone@example.com, ${EMAIL}`);
  });

  it('is answered a code request as a listed address is, and no code is sent', async () => {
    const listed = await call('POST /auth/code/start', { email: EMAIL });
    asked = [];
    const first = await call('POST /auth/code/start', { email: STRANGER });
    const second = await call('POST /auth/code/start', { email: STRANGER });
    expect(asked).toEqual([]);
    for (const res of [first, second]) {
      expect(res.statusCode).toBe(listed.statusCode);
      expect(res.headers).toEqual(listed.headers);
      expect(res.cookies).toEqual(listed.cookies);
      expect(Object.keys(JSON.parse(res.body!))).toEqual(Object.keys(JSON.parse(listed.body!)));
    }
    // As long as a real one, so the length does not tell; a new one every time.
    const [one, two] = [first, second].map((res) => JSON.parse(res.body!).challenge as string);
    const real = sealed('x'.repeat(1575));
    expect(one).toHaveLength(real.length);
    expect(two).toHaveLength(real.length);
    expect(one).not.toBe(two);
  });

  it('is refused any code, and Cognito is not asked', async () => {
    const started = await call('POST /auth/code/start', { email: STRANGER });
    const { challenge } = JSON.parse(started.body!);
    // Cognito would accept all of these: it is not asked.
    for (const body of [
      { email: STRANGER, challenge, code: '12345678' },
      { email: STRANGER, challenge, code: '00000000' },
      { ...CODE, email: STRANGER },
    ]) {
      const res = await call('POST /auth/code/verify', body);
      expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.codeWrong']);
      expect(res.cookies).toBeUndefined();
    }
    expect(asked).toEqual([]);
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  // Cognito answers for an address it does not know, so there is nothing for the relay to hide.
  it('is asked for a passkey as any address is, by Cognito', async () => {
    const res = await call('POST /auth/passkey/start', { email: STRANGER });
    expect(JSON.parse(res.body!)).toEqual({
      challenge: 'cognito-challenge',
      options: { challenge: 'abc' },
    });
    expect(asked).toEqual([
      [
        'InitiateAuthCommand',
        expect.objectContaining({
          AuthParameters: expect.objectContaining({
            USERNAME: STRANGER,
            PREFERRED_CHALLENGE: 'WEB_AUTHN',
          }),
        }),
      ],
    ]);
  });

  it.each(REFUSED)('is refused by %s with %s, and given no session', async (way, key) => {
    const res = await signInBy[way](STRANGER);
    expect([res.statusCode, keyOf(res)]).toEqual([401, key]);
    expect(res.cookies).toBeUndefined();
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  it('is refused by a passkey Cognito would accept', async () => {
    const res = await call('POST /auth/passkey/verify', { ...ASSERTION, email: STRANGER });
    expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.passkeyRefused']);
    expect(res.cookies).toBeUndefined();
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  // Each address is listed as it is typed: a tag or a longer name does not borrow a listed one.
  it.each(['olena+test01@example.com', 'xolena@example.com', 'olena@example.com.test'])(
    'is not let in as %s, which only looks like a listed address',
    async (address) => {
      const res = await signInBy['a code'](address);
      expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.codeWrong']);
    },
  );
});

// A dev stack created without a list has an empty one, and shuts everyone out.
describe('an empty list', () => {
  beforeEach(() => {
    relay = relayOf('');
  });

  it.each(REFUSED)('lets nobody in by %s: %s', async (way, key) => {
    const res = await signInBy[way](EMAIL);
    expect([res.statusCode, keyOf(res)]).toEqual([401, key]);
    expect(await inner.select().from(sessions)).toEqual([]);
  });

  it('sends no code', async () => {
    await call('POST /auth/code/start', { email: EMAIL });
    expect(asked).toEqual([]);
  });
});

describe('an address on the list', () => {
  beforeEach(() => {
    relay = relayOf(' Someone@example.com , Olena@EXAMPLE.com ');
  });

  it.each(WAYS.flatMap((way) => [EMAIL, 'OLENA@Example.com'].map((who) => [way, who] as const)))(
    'signs in by %s as %s',
    async (way, address) => {
      const res = await signInBy[way](address);
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body!)).toMatchObject({ userId: SUB, email: EMAIL });
      expect(res.cookies![0]).toMatch(/^__Host-Http-session=[\w-]{43}; /);
      expect(await inner.select().from(sessions)).toHaveLength(1);
    },
  );

  it('is sent a code by Cognito, whose challenge is the one answered', async () => {
    const res = await call('POST /auth/code/start', { email: 'OLENA@Example.com' });
    expect(openedIn(res)).toBe('cognito-challenge');
    expect(asked.find(([name]) => name === 'AdminCreateUserCommand')?.[1]).toMatchObject({
      Username: EMAIL,
    });
  });
});

describe('no list, as in production', () => {
  it.each(WAYS)('lets any address in by %s', async (way) => {
    const res = await signInBy[way]('stranger@example.com');
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body!)).toMatchObject({ email: 'stranger@example.com' });
    expect(await inner.select().from(sessions)).toHaveLength(1);
  });
});

describe('the session', () => {
  // R-AUTH-2: the cookie is the browser's for as long as a session can last; the table ends it.
  it.each([
    ['a code', () => call('POST /auth/code/verify', CODE)],
    ['a passkey', () => call('POST /auth/passkey/verify', ASSERTION)],
    [
      'Google',
      async () => {
        const { flow, state } = await leaveForGoogle();
        return call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]);
      },
    ],
  ])(
    'begun with %s has a cookie for a year, and still ends after 90 days unused',
    async (_, signInBy) => {
      const res = await signInBy();
      expect(JSON.parse(res.body!).expiresAt).toBe(new Date(clock + 90 * DAY).toISOString());
      expect(res.cookies![0]).toMatch(/^__Host-Http-session=[\w-]{43}; .*Max-Age=31536000/);
      const cookie = [res.cookies![0].split(';')[0]];
      clock += 90 * DAY;
      const later = await call('GET /auth/session', undefined, cookie);
      expect([later.statusCode, keyOf(later)]).toEqual([401, 'auth.sessionExpired']);
    },
  );

  it('says who is signed in and is extended in the table alone, with no cookie', async () => {
    const cookie = await signIn();
    clock += 10 * DAY;
    const res = await call('GET /auth/session', undefined, cookie);
    const expiresAt = new Date(clock + 90 * DAY);
    expect(JSON.parse(res.body!)).toEqual({
      userId: SUB,
      email: EMAIL,
      expiresAt: expiresAt.toISOString(),
    });
    expect(res.cookies).toBeUndefined();
    const [row] = await inner.select().from(sessions);
    expect(row?.expiresAt).toEqual(expiresAt);
  });

  // A late answer would clear, or replace, a cookie another tab has just been given.
  it.each([['GET /auth/session'], ['GET /auth/passkeys'], ['POST /auth/passkey/register/start']])(
    '%s answers an unknown or expired one with its key, and writes no cookie',
    async (route) => {
      const unknown = await call(route, undefined, [`__Host-Http-session=${'a'.repeat(43)}`]);
      const cookie = await signIn();
      clock += 90 * DAY;
      const expired = await call(route, undefined, cookie);
      for (const res of [unknown, expired]) {
        expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.sessionExpired']);
        expect(res.cookies).toBeUndefined();
      }
    },
  );

  it('ends at sign-out, for a copied cookie too', async () => {
    const cookie = await signIn();
    const out = await call('POST /auth/sign-out', undefined, cookie);
    expect(out.statusCode).toBe(204);
    expect(out.cookies).toHaveLength(1);
    expect(out.cookies![0]).toMatch(/^__Host-Http-session=; .*Max-Age=0/);
    expect((await call('GET /auth/session', undefined, cookie)).statusCode).toBe(401);
  });

  it('is replaced by the next sign-in from the same client', async () => {
    const cookie = await signIn();
    await call('POST /auth/code/verify', CODE, cookie);
    expect((await call('GET /auth/session', undefined, cookie)).statusCode).toBe(401);
    expect(await inner.select().from(sessions)).toHaveLength(1);
  });
});

describe('every route', () => {
  // R-NFR-5, R-AUTH-2.
  it('keeps every Cognito token out of its answer', async () => {
    const cookie = await signIn();
    const { start, flow, state } = await leaveForGoogle();
    const results = [
      start,
      await call('POST /auth/google/verify', { state, code: 'the-code' }, [flow]),
      await call('POST /auth/code/start', { email: EMAIL }),
      await call('POST /auth/code/verify', CODE),
      await call('POST /auth/passkey/start', { email: EMAIL }),
      await call('POST /auth/passkey/verify', ASSERTION),
      await call('POST /auth/passkey/register/start', undefined, cookie),
      await call('POST /auth/passkey/register/verify', { credential: { id: 'key' } }, cookie),
      await call('GET /auth/passkeys', undefined, cookie),
      await call('POST /auth/passkey/delete', { id: 'key' }, cookie),
      await call('GET /auth/session', undefined, cookie),
      await call('POST /auth/sign-out', undefined, cookie),
    ];
    for (const res of results) {
      expect(res.statusCode).toBeLessThan(300);
      const whole = JSON.stringify(res);
      for (const token of [TOKENS.AccessToken, TOKENS.IdToken, TOKENS.RefreshToken]) {
        expect(whole).not.toContain(token);
      }
      for (const cookie of res.cookies ?? []) expect(cookie).toContain('; HttpOnly');
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('refuses a POST without the header a foreign page cannot send', async () => {
    const res = await relay({
      routeKey: 'POST /auth/code/start',
      headers: {},
      body: JSON.stringify({ email: EMAIL }),
    });
    expect([res.statusCode, keyOf(res)]).toEqual([400, 'auth.requestInvalid']);
    expect(asked).toEqual([]);
  });

  it.each([
    ['no body', undefined],
    ['not an address', { email: 'olena' }],
    ['an address too long for Cognito', { email: `olena@${'a'.repeat(60)}.${'b'.repeat(60)}.com` }],
    ['an unknown field', { email: EMAIL, password: 'x' }],
  ])('refuses %s', async (_, body) => {
    const res = await call('POST /auth/code/start', body);
    expect([res.statusCode, keyOf(res)]).toEqual([400, 'auth.requestInvalid']);
  });

  it('reads the client secret once, and again after a failed read', async () => {
    const secret = secretOf(idp, 'pool', 'client');
    answers.DescribeUserPoolClientCommand = () => {
      throw refusal('TooManyRequestsException');
    };
    await expect(secret()).rejects.toThrow();
    answers = answering();
    expect([await secret(), await secret()]).toEqual(['secret', 'secret']);
    expect(asked).toHaveLength(2);
  });

  it('refuses what Cognito finds malformed', async () => {
    const malformed = () => {
      throw refusal('InvalidParameterException', 'Credential data is not valid.');
    };
    answers.RespondToAuthChallengeCommand = malformed;
    const res = await call('POST /auth/passkey/verify', ASSERTION);
    expect([res.statusCode, keyOf(res)]).toEqual([400, 'auth.requestInvalid']);
  });

  // Cognito gives its own misconfiguration the name it gives malformed input.
  it('reports a misconfigured client as a fault, and logs it', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    answers.InitiateAuthCommand = () => {
      throw refusal('InvalidParameterException', 'USER_AUTH flow not enabled for this client');
    };
    for (const route of ['POST /auth/code/start', 'POST /auth/passkey/start']) {
      logged.mockClear();
      const res = await call(route, { email: EMAIL });
      expect([res.statusCode, keyOf(res)]).toEqual([500, 'auth.unavailable']);
      expect(logged).toHaveBeenCalledOnce();
    }
  });

  // R-NFR-6. Drizzle puts a failed query's values in its message.
  it('logs a database fault without the values of its query', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    logged.mockClear();
    const fault = new DrizzleQueryError('insert into "sessions"', [EMAIL], new Error('no disk'));
    answers.RespondToAuthChallengeCommand = () => {
      throw fault;
    };
    expect((await call('POST /auth/code/verify', CODE)).statusCode).toBe(500);
    const text = inspect(logged.mock.calls);
    expect(text).toContain('no disk');
    expect(text).not.toContain(EMAIL);
  });

  it('answers a fault with a key and no detail', async () => {
    answers.InitiateAuthCommand = () => {
      throw refusal('InternalErrorException', 'inner detail');
    };
    const res = await call('POST /auth/code/start', { email: EMAIL });
    expect([res.statusCode, res.body]).toEqual([500, '{"error":"auth.unavailable"}']);
  });
});

// R-NFR-9: what a script left running may cost. Five codes an hour for an address, 500 codes and
// 300 new accounts a day, which are UTC days. Hundreds of requests make a test long.
describe('the limits on emailed codes', () => {
  const NEWCOMER = 'newcomer@example.com';
  const OTHER = 'taras@example.com';
  // As long as the session Cognito gives with an emailed code, so a made-up challenge has to be.
  const SESSION = 'cognito-session-'.padEnd(1575, 'x');
  const MIDNIGHT = Date.parse('2026-12-19T00:00:00.000Z');
  const PER_ADDRESS = 5;
  const CODES = 500;
  const ACCOUNTS = 300;

  let begin: number;
  beforeEach(() => {
    begin = clock;
    const initiate = answers.InitiateAuthCommand;
    answers.InitiateAuthCommand = (input, options) => ({
      ...(initiate(input, options) as object),
      Session: SESSION,
    });
  });

  const at = (minute: number) => begin + minute * 60_000;
  const start = (address: string) => call('POST /auth/code/start', { email: address });
  /** All at once, so a limit that is read before it is written lets every one of them through. */
  const startAll = (addresses: string[]) => Promise.all(addresses.map(start));
  const strangers = (count: number) =>
    Array.from({ length: count }, (_, n) => `person${n}@example.com`);
  const names = () => asked.map(([name]) => name);
  const sent = (name: string) => names().filter((sentName) => sentName === name).length;
  const challengeOf = (res: ApiResult) => JSON.parse(res.body!).challenge as string;
  const rows = () => inner.select().from(codeLimits);
  /** All an answer shows but the challenge, which is different every time: how long it is is shown. */
  const shapeOf = (res: ApiResult) => {
    const body = JSON.parse(res.body ?? '{}');
    return {
      statusCode: res.statusCode,
      headers: res.headers,
      cookies: res.cookies,
      keys: Object.keys(body),
      error: body.error,
      length: body.challenge?.length as number | undefined,
    };
  };
  const answeredAll = (results: ApiResult[]) =>
    expect(new Set(results.map((res) => res.statusCode))).toEqual(new Set([200]));

  /** Every place among the day's new accounts, each taken by an address of its own. */
  const useUpAccounts = async () => {
    answeredAll(await startAll(strangers(ACCOUNTS)));
    asked = [];
  };
  /** Every place among the day's codes, for addresses that have an account already. */
  const useUpCodes = async () => {
    const addresses = strangers(CODES);
    for (const address of addresses) known.add(address);
    answeredAll(await startAll(addresses));
    asked = [];
  };

  describe('the challenge', () => {
    it('is sealed: not the one Cognito gave, new every time, and opened at verify', async () => {
      known.add(EMAIL);
      const first = challengeOf(await start(EMAIL));
      const second = challengeOf(await start(EMAIL));
      expect(first).not.toBe(second);
      for (const sealed of [first, second]) {
        expect(sealed).toMatch(/^[\w-]+$/);
        expect(sealed).not.toContain('cognito-session');
      }
      asked = [];
      const res = await call('POST /auth/code/verify', { ...CODE, challenge: first });
      expect(res.statusCode).toBe(200);
      const [, opened] = asked.find(([name]) => name === 'RespondToAuthChallengeCommand')!;
      expect(opened).toMatchObject({ ChallengeName: 'EMAIL_OTP', Session: SESSION });
    });

    // Cognito would tell the two apart: it knows whose challenge a real one is.
    it('is of a code that no longer works for any other address, made up or not', async () => {
      await useUpAccounts();
      known.add(EMAIL);
      for (const address of [EMAIL, NEWCOMER]) {
        const challenge = challengeOf(await start(address));
        asked = [];
        const res = await call('POST /auth/code/verify', { ...CODE, email: OTHER, challenge });
        expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.codeExpired']);
        expect(asked).toEqual([]);
      }
    });

    it('is as long whatever Cognito gave', async () => {
      const long = challengeOf(await start(EMAIL));
      answers.InitiateAuthCommand = () => ({ ChallengeName: 'EMAIL_OTP', Session: 'short' });
      expect(challengeOf(await start(OTHER))).toHaveLength(long.length);
    });

    it('that the relay did not seal is of a code that no longer works', async () => {
      const sealed = challengeOf(await start(EMAIL));
      asked = [];
      for (const challenge of ['x', SESSION, sealed.slice(4), sealed.slice(0, -4)]) {
        const res = await call('POST /auth/code/verify', { ...CODE, challenge });
        expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.codeExpired']);
      }
      expect(asked).toEqual([]);
    });
  });

  describe('the new accounts of a day', () => {
    it('are asked after, and made only for an address that has none', async () => {
      await start(' Olena@Example.com ');
      expect(names()).toEqual([
        'AdminGetUserCommand',
        'AdminCreateUserCommand',
        'InitiateAuthCommand',
      ]);
      expect(asked[0][1]).toEqual({ UserPoolId: 'eu-north-1_pool', Username: EMAIL });
      asked = [];
      await start(EMAIL);
      expect(names()).toEqual(['AdminGetUserCommand', 'InitiateAuthCommand']);
    });

    it('stop at 300: a new address gets no account, a known one its code', async () => {
      await useUpAccounts();
      known.add(EMAIL);
      const fresh = await start(NEWCOMER);
      expect(fresh.statusCode).toBe(200);
      expect(names()).not.toContain('AdminCreateUserCommand');
      expect(names()).not.toContain('InitiateAuthCommand');
      expect(known.has(NEWCOMER)).toBe(false);

      asked = [];
      const old = await start(EMAIL);
      expect(old.statusCode).toBe(200);
      expect(names()).toContain('InitiateAuthCommand');
      expect(names()).not.toContain('AdminCreateUserCommand');
    });

    it('answer a new address as a known one, wrong code and all', async () => {
      await useUpAccounts();
      known.add(EMAIL);
      const fresh = await start(NEWCOMER);
      const old = await start(EMAIL);
      expect(shapeOf(old).length).toBeGreaterThan(0);
      expect(shapeOf(fresh)).toEqual(shapeOf(old));

      const verify = (address: string, res: ApiResult) =>
        call('POST /auth/code/verify', { ...CODE, email: address, challenge: challengeOf(res) });
      // Cognito would accept this code, and is not asked.
      asked = [];
      const forNew = await verify(NEWCOMER, fresh);
      expect(asked).toEqual([]);
      answers.RespondToAuthChallengeCommand = () => {
        throw refusal('CodeMismatchException', 'Invalid code or auth state for the user.');
      };
      const forKnown = await verify(EMAIL, old);
      expect(sent('RespondToAuthChallengeCommand')).toBe(1);
      for (const res of [forNew, forKnown]) {
        expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.codeWrong']);
        expect(res.cookies).toBeUndefined();
      }
      expect(shapeOf(forNew)).toEqual(shapeOf(forKnown));
      expect(await inner.select().from(sessions)).toEqual([]);
    });

    it('are made again from the next UTC day', async () => {
      await useUpAccounts();
      clock = MIDNIGHT - 1;
      await start(NEWCOMER);
      expect(known.has(NEWCOMER)).toBe(false);
      clock = MIDNIGHT;
      await start(OTHER);
      expect(known.has(OTHER)).toBe(true);
    });
  });

  describe('the codes for one address', () => {
    it.each([
      ['has an account', async () => void known.add(EMAIL)],
      ['has none, the accounts of the day being used up', useUpAccounts],
    ])('are five in an hour for an address that %s', async (_, setup) => {
      await setup();
      for (const minute of [0, 56, 57, 58, 59]) {
        clock = at(minute);
        expect((await start(EMAIL)).statusCode, `minute ${minute}`).toBe(200);
      }
      asked = [];
      // The hour counts from the last code sent, and a refusal does not move it.
      for (const minute of [61, 118]) {
        clock = at(minute);
        const res = await start(EMAIL);
        const refused = [res.statusCode, keyOf(res)];
        expect(refused, `minute ${minute}`).toEqual([429, 'auth.tooManyAttempts']);
      }
      expect(asked).toEqual([]);
      expect((await start(OTHER)).statusCode).toBe(200);
      clock = at(119);
      expect((await start(EMAIL)).statusCode).toBe(200);
    });

    it('are counted for an address however it is typed', async () => {
      for (const typed of [
        ' Olena@Example.com ',
        'OLENA@EXAMPLE.COM',
        EMAIL,
        ' olena@example.com',
        'Olena@example.com',
      ]) {
        expect((await start(typed)).statusCode, typed).toBe(200);
      }
      const res = await start('olena@EXAMPLE.com ');
      expect([res.statusCode, keyOf(res)]).toEqual([429, 'auth.tooManyAttempts']);
    });
  });

  describe('the codes of a day', () => {
    it('stop at 500: a new address and a known one are refused alike, and Cognito is not asked', async () => {
      await useUpCodes();
      known.add(EMAIL);
      // One has had a code today, one has not, and one has no account.
      const results: ApiResult[] = [];
      for (const address of [strangers(1)[0], EMAIL, NEWCOMER]) results.push(await start(address));
      for (const res of results) {
        expect([res.statusCode, keyOf(res)]).toEqual([429, 'auth.codesUsedUp']);
      }
      expect(new Set(results.map((res) => JSON.stringify(shapeOf(res)))).size).toBe(1);
      expect(asked).toEqual([]);
    });

    it('leave Google and passkeys signing in', async () => {
      await useUpCodes();
      for (const way of ['a passkey', 'Google'] as const) {
        const res = await signInBy[way](EMAIL);
        expect([way, res.statusCode]).toEqual([way, 200]);
        expect(res.cookies![0]).toMatch(/^__Host-Http-session=[\w-]{43}; /);
      }
    });

    it('are sent again from the next UTC day', async () => {
      await useUpCodes();
      clock = MIDNIGHT - 1;
      expect(keyOf(await start(NEWCOMER))).toBe('auth.codesUsedUp');
      clock = MIDNIGHT;
      for (const address of [NEWCOMER, strangers(1)[0]]) {
        expect((await start(address)).statusCode, address).toBe(200);
      }
    });
  });

  // Two requests at the same moment must not both find the last place free.
  describe('asked at the same moment', () => {
    it('five of eight codes for one address are sent', async () => {
      known.add(EMAIL);
      const results = await startAll(Array.from({ length: 8 }, () => EMAIL));
      const sentOnes = results.filter((res) => res.statusCode === 200);
      const refused = results.filter((res) => res.statusCode === 429);
      expect(sentOnes).toHaveLength(PER_ADDRESS);
      expect(refused.map(keyOf)).toEqual(Array(8 - PER_ADDRESS).fill('auth.tooManyAttempts'));
      expect(sent('InitiateAuthCommand')).toBe(PER_ADDRESS);
    });

    it('300 accounts of 310 new addresses are made, and all are answered', async () => {
      answeredAll(await startAll(strangers(ACCOUNTS + 10)));
      expect(sent('AdminCreateUserCommand')).toBe(ACCOUNTS);
      expect(sent('InitiateAuthCommand')).toBe(ACCOUNTS);
      expect(known.size).toBe(ACCOUNTS);
    });

    it('500 codes of 510 are sent, and the rest refused', async () => {
      const addresses = strangers(CODES + 10);
      for (const address of addresses) known.add(address);
      const results = await startAll(addresses);
      expect(results.filter((res) => res.statusCode === 200)).toHaveLength(CODES);
      const refused = results.filter((res) => res.statusCode !== 200);
      expect(refused.map((res) => [res.statusCode, keyOf(res)])).toEqual(
        Array(10).fill([429, 'auth.codesUsedUp']),
      );
      expect(sent('InitiateAuthCommand')).toBe(CODES);
    });
  });

  describe('an address dev does not list', () => {
    // Asked before any limit, so a stranger neither uses up a place nor is told of one.
    it('is counted nowhere', async () => {
      relay = relayOf(EMAIL);
      for (let n = 0; n < 2 * PER_ADDRESS; n++) {
        expect((await start('stranger@example.com')).statusCode).toBe(200);
      }
      expect(await rows()).toEqual([]);
      await start(EMAIL);
      expect((await rows()).length).toBeGreaterThan(0);
    });
  });

  // R-NFR-6: an address is guessable, so its plain hash would give it away as well.
  describe('what is kept', () => {
    it('shows neither the address nor its plain hash', async () => {
      await start(' Olena@Example.com ');
      const kept = await rows();
      expect(kept.length).toBeGreaterThan(0);
      const stored = JSON.stringify(kept);
      const hashes = (['hex', 'base64', 'base64url'] as const).map((encoding) =>
        createHash('sha256').update(EMAIL).digest(encoding),
      );
      for (const shown of [EMAIL, 'olena', 'example.com', ...hashes]) {
        expect(stored).not.toContain(shown);
      }
    });

    it('is gone once its hour has passed, when another address asks', async () => {
      await start(EMAIL);
      const mine = (await rows()).find((row) => row.endsAt.getTime() === begin + HOUR);
      expect(mine).toBeDefined();
      clock += HOUR;
      await start(OTHER);
      const left = await rows();
      expect(left.map((row) => row.name)).not.toContain(mine!.name);
      expect(left.filter((row) => row.endsAt.getTime() <= clock)).toEqual([]);
    });
  });
}, 60_000);
