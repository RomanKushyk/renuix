import { PGlite } from '@electric-sql/pglite';
import { DrizzleQueryError } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRelay, secretOf, type IdentityClient } from './auth';
import type { ApiEvent } from './http';
import { applyMigrations, type MigrationDb } from './migrate';
import { sessions } from './schema';
import type { SessionDb } from './sessions';

const FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));
const DAY = 86_400_000;
// Shaped like Cognito's: a UUID whose variant bits are not RFC 9562's.
const SUB = '00000000-0000-7000-0000-000000000001';
const EMAIL = 'olena@example.com';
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
type Answers = Record<string, (input: Input) => unknown>;

/** Cognito as the throwaway pool answered it, one function per command. */
const answering = (): Answers => ({
  DescribeUserPoolClientCommand: () => ({ UserPoolClient: { ClientSecret: 'secret' } }),
  AdminCreateUserCommand: () => ({}),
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
  CompleteWebAuthnRegistrationCommand: () => ({}),
});

const inner = drizzle(new PGlite());
let answers: Answers;
let asked: [string, Input][];
let clock: number;
let redeemed: [string, RequestInit][];
let tokenEndpoint: () => Response;
const idp = {
  send: async (command: { input: Input }) => {
    const { name } = command.constructor;
    asked.push([name, command.input]);
    return answers[name](command.input);
  },
} as unknown as IdentityClient;

const relay = createRelay({
  idp,
  db: inner as unknown as SessionDb,
  pool: 'eu-north-1_pool',
  client: 'client',
  secret: async () => 'secret',
  now: () => clock,
  domain: 'auth.dev.renuix.com',
  callback: 'http://localhost:3482/auth/callback',
  fetch: async (url, init) => {
    redeemed.push([String(url), init!]);
    return tokenEndpoint();
  },
});

const call = (routeKey: string, body?: unknown, cookies: string[] = []) =>
  relay({
    routeKey,
    headers: { 'x-csrf': '1' },
    cookies,
    body: body === undefined ? undefined : JSON.stringify(body),
  } satisfies ApiEvent);
const signIn = async () => {
  const res = await call('POST /auth/code/verify', CODE);
  return [res.cookies![0].split(';')[0]];
};
/** A Google sign-in up to Cognito's redirect back: the URL it left for and the flow's cookie. */
const leaveForGoogle = async () => {
  const start = await call('POST /auth/google/start');
  const url = new URL(JSON.parse(start.body!).url);
  const flow = start.cookies![0].split(';')[0];
  return { start, url, flow, state: url.searchParams.get('state')! };
};
const keyOf = (res: { body?: string }) => JSON.parse(res.body ?? '{}').error;

const CODE = { email: EMAIL, challenge: 'cognito-challenge', code: '12345678' };
const ASSERTION = { email: EMAIL, challenge: 'cognito-challenge', credential: { id: 'key' } };

beforeAll(() => applyMigrations(inner as unknown as MigrationDb, FOLDER));
beforeEach(async () => {
  answers = answering();
  asked = [];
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
});

describe('the email code', () => {
  it('is sent to a new address and to a known one with the same answer', async () => {
    const fresh = await call('POST /auth/code/start', { email: ' Olena@Example.com ' });
    expect(fresh.statusCode).toBe(200);
    expect(JSON.parse(fresh.body!)).toEqual({ challenge: 'cognito-challenge' });
    expect(asked.find(([name]) => name === 'AdminCreateUserCommand')?.[1]).toMatchObject({
      Username: EMAIL,
      // Cognito's own invitation would be a second message.
      MessageAction: 'SUPPRESS',
    });

    answers.AdminCreateUserCommand = () => {
      throw refusal('UsernameExistsException');
    };
    expect(await call('POST /auth/code/start', { email: EMAIL })).toEqual(fresh);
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
    for (const part of ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict', 'Max-Age=7776000']) {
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

describe('a Google sign-in', () => {
  it('leaves for Google by way of Cognito, bound to the client that began it', async () => {
    const { start, url } = await leaveForGoogle();
    expect(start.statusCode).toBe(200);
    expect(url.origin + url.pathname).toBe('https://auth.dev.renuix.com/oauth2/authorize');
    const { state, code_challenge, ...sent } = Object.fromEntries(url.searchParams);
    expect(sent).toEqual({
      response_type: 'code',
      client_id: 'client',
      redirect_uri: 'http://localhost:3482/auth/callback',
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
      redirect_uri: 'http://localhost:3482/auth/callback',
    });
    expect(createHash('sha256').update(code_verifier).digest('base64url')).toBe(
      url.searchParams.get('code_challenge'),
    );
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

describe('the session', () => {
  it('says who is signed in, and its cookie follows the new expiry', async () => {
    const cookie = await signIn();
    clock += 10 * DAY;
    const res = await call('GET /auth/session', undefined, cookie);
    expect(JSON.parse(res.body!)).toEqual({
      userId: SUB,
      email: EMAIL,
      expiresAt: new Date(clock + 90 * DAY).toISOString(),
    });
    expect(res.cookies![0]).toContain(`${cookie[0]}; `);
    expect(res.cookies![0]).toContain('Max-Age=7776000');
  });

  it('answers 401 with its key and clears the cookie once expired', async () => {
    const cookie = await signIn();
    clock += 90 * DAY;
    const res = await call('GET /auth/session', undefined, cookie);
    expect([res.statusCode, keyOf(res)]).toEqual([401, 'auth.sessionExpired']);
    expect(res.cookies![0]).toMatch(/^__Host-Http-session=; .*Max-Age=0/);
  });

  it('ends at sign-out, for a copied cookie too', async () => {
    const cookie = await signIn();
    const out = await call('POST /auth/sign-out', undefined, cookie);
    expect(out.statusCode).toBe(204);
    expect(out.cookies![0]).toContain('Max-Age=0');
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
