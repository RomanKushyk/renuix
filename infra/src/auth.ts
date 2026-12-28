// `/auth/*`: the only holder of a Cognito token, and of the client secret that obtains one (Auth).
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { drizzle } from '@aws/aurora-dsql-drizzle';
import {
  AdminCreateUserCommand,
  AdminGetUserCommand,
  CognitoIdentityProviderClient,
  CompleteWebAuthnRegistrationCommand,
  DeleteWebAuthnCredentialCommand,
  DescribeUserPoolClientCommand,
  InitiateAuthCommand,
  ListWebAuthnCredentialsCommand,
  RespondToAuthChallengeCommand,
  StartWebAuthnRegistrationCommand,
  type AuthenticationResultType,
  type CompleteWebAuthnRegistrationCommandInput,
} from '@aws-sdk/client-cognito-identity-provider';
import { z } from 'zod';
import { allowListOf } from './allow-list';
import { takeAccount, takeCode, type LimitDb } from './code-limits';
import {
  CLEARED,
  SESSION,
  answer,
  cookieIn,
  cookieOf,
  isForgeable,
  jsonIn,
  sessionIdIn,
  type ApiEvent,
  type ApiResult,
} from './http';
import {
  aaguidOf,
  addPasskey,
  deviceOf,
  followCognito,
  hasPasskey,
  listPasskeys,
  removePasskeys,
  type PasskeyDb,
} from './passkeys';
import { seal, unseal } from './seal';
import {
  LONGEST,
  createSession,
  endSession,
  readSession,
  rootCause,
  userOf,
  type SessionDb,
} from './sessions';

export type IdentityClient = Pick<CognitoIdentityProviderClient, 'send'>;

/** Every refusal, by the key the client translates. */
const REFUSALS = {
  'auth.requestInvalid': 400,
  'auth.codeWrong': 401,
  'auth.codeExpired': 401,
  'auth.googleRefused': 401,
  'auth.passkeyRefused': 401,
  'auth.sessionExpired': 401,
  'auth.emailUnverified': 403,
  'auth.signInAgain': 403,
  'auth.passkeyUnknown': 404,
  'auth.tooManyAttempts': 429,
  'auth.codesUsedUp': 429,
  'auth.unavailable': 500,
} as const;
class Refusal extends Error {
  constructor(readonly key: keyof typeof REFUSALS) {
    super(key);
  }
}

/** Cognito's refusal as ours, or the error itself when it is a fault and not a refusal. */
const refusedAs = (err: unknown, names: Record<string, keyof typeof REFUSALS>) => {
  const { name, message } = err as Error;
  // The lockout has the name of any other refusal; only its message tells it apart.
  const locked = name === 'NotAuthorizedException' && /attempts/i.test(message);
  if (locked || name === 'TooManyRequestsException') return new Refusal('auth.tooManyAttempts');
  return name in names ? new Refusal(names[name]) : err;
};
// The client's own challenge and credential go to Cognito here, so an invalid parameter is the
// client's. Where a sign-in starts, the same name reports our settings.
const CODE_REFUSALS = {
  InvalidParameterException: 'auth.requestInvalid',
  CodeMismatchException: 'auth.codeWrong',
  ExpiredCodeException: 'auth.codeExpired',
  NotAuthorizedException: 'auth.codeExpired',
} as const;
// Cognito makes this up for some addresses with no account; none of ours has a password to reset.
const PASSKEY_START_REFUSALS = { PasswordResetRequiredException: 'auth.passkeyRefused' } as const;
const PASSKEY_REFUSALS = {
  InvalidParameterException: 'auth.requestInvalid',
  CodeMismatchException: 'auth.passkeyRefused',
  NotAuthorizedException: 'auth.passkeyRefused',
} as const;
const REGISTRATION_REFUSALS = {
  NotAuthorizedException: 'auth.signInAgain',
  InvalidParameterException: 'auth.passkeyRefused',
  LimitExceededException: 'auth.passkeyRefused',
  WebAuthnChallengeNotFoundException: 'auth.passkeyRefused',
  WebAuthnClientMismatchException: 'auth.passkeyRefused',
  WebAuthnCredentialNotSupportedException: 'auth.passkeyRefused',
  WebAuthnOriginNotAllowedException: 'auth.passkeyRefused',
  WebAuthnRelyingPartyMismatchException: 'auth.passkeyRefused',
} as const;

// 128 is the longest username Cognito takes.
const email = z.string().trim().toLowerCase().pipe(z.email().max(128));
const challenge = z.string().min(1);
const credential = z.looseObject({ id: z.string() });
const StartBody = z.strictObject({ email });
const CodeBody = z.strictObject({ email, challenge, code: z.string().trim().min(1) });
const PasskeyBody = z.strictObject({ email, challenge, credential });
const RegistrationBody = z.strictObject({ credential });
const DeleteBody = z.strictObject({ id: z.string().min(1) });
// What Cognito's redirect carries back to the client, so not strict: the code, or why there is none.
const GoogleBody = z.union([
  z.object({ state: z.string(), code: z.string().min(1) }),
  z.object({
    error: z.string().max(64),
    error_description: z.string().optional(),
  }),
]);
const CodeTokens = z.object({ access_token: z.string(), id_token: z.string() });
const GoogleClaims = z.object({ email, email_verified: z.boolean() });

// The flow in progress: its state and its verifier, held by the client that began it and by no
// script (RFC 9700 §2.1.1).
const FLOW = '__Host-Http-google';
const FLOW_SECONDS = 15 * 60;

// The client gets the challenge of an emailed code sealed, so it cannot tell Cognito's from one made
// up. Each is filled up to one length, more than Cognito's has, and opens for its own address alone.
const MADE_UP = '';
const CHALLENGE_LENGTH = 2048;
const purposeOf = (username: string) => `renuix code challenge ${username}`;

const bodyOf = <T>(schema: z.ZodType<T>, event: ApiEvent): T => {
  try {
    return schema.parse(jsonIn(event));
  } catch {
    throw new Refusal('auth.requestInvalid');
  }
};

/** The claims of a token Cognito has just answered with over TLS, so its signature is not checked. */
const claimsOf = <T>(schema: z.ZodType<T>, jwt: string) =>
  schema.parse(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')));

/** The client's secret, read from Cognito and cached, so there is no second copy to drift. */
export const secretOf = (idp: IdentityClient, pool: string, client: string) => {
  let secret: string | undefined;
  return async () => {
    const asked = new DescribeUserPoolClientCommand({ UserPoolId: pool, ClientId: client });
    secret ??= (await idp.send(asked)).UserPoolClient?.ClientSecret;
    if (!secret) throw new Error('the app client has no secret');
    return secret;
  };
};

export const createRelay = (deps: {
  idp: IdentityClient;
  db: SessionDb & PasskeyDb & LimitDb;
  pool: string;
  client: string;
  secret: () => Promise<string>;
  now: () => number;
  /** The pool's own domain, which only a Google sign-in goes through. */
  domain: string;
  /** Where Cognito may send the browser back to: a page of each client, which calls the relay. */
  callbacks: string[];
  /** Whether an address may sign in here at all. */
  allowed: (email: string) => boolean;
  fetch: typeof fetch;
}) => {
  const { idp, db, pool, client, secret, now, domain, callbacks, allowed, fetch } = deps;

  const identified = async (username: string) => {
    const hash = createHmac('sha256', await secret()).update(username + client);
    return { USERNAME: username, SECRET_HASH: hash.digest('base64') };
  };

  const initiate = async (username: string, preferred: 'EMAIL_OTP' | 'WEB_AUTHN') => {
    const command = new InitiateAuthCommand({
      AuthFlow: 'USER_AUTH',
      ClientId: client,
      AuthParameters: { ...(await identified(username)), PREFERRED_CHALLENGE: preferred },
    });
    const asked = await idp.send(command).catch((err: unknown) => {
      throw refusedAs(err, preferred === 'WEB_AUTHN' ? PASSKEY_START_REFUSALS : {});
    });
    return asked.ChallengeName === preferred && asked.Session ? asked : undefined;
  };

  const hasAccount = async (username: string) => {
    const command = new AdminGetUserCommand({ UserPoolId: pool, Username: username });
    try {
      await idp.send(command);
      return true;
    } catch (err) {
      if ((err as Error).name === 'UserNotFoundException') return false;
      throw refusedAs(err, {});
    }
  };

  const codeChallenge = async (username: string, challenge: string) => {
    const filled = challenge.padEnd(CHALLENGE_LENGTH);
    return answer(200, { challenge: seal(await secret(), purposeOf(username), filled) });
  };
  const openChallenge = async (username: string, sealed: string) => {
    const key = await secret();
    let challenge: string;
    try {
      challenge = unseal(key, purposeOf(username), sealed).trimEnd();
    } catch {
      throw new Refusal('auth.codeExpired');
    }
    if (challenge === MADE_UP) throw new Refusal('auth.codeWrong');
    return challenge;
  };

  /** The one moment the relay surely has a token to ask with. A failure costs no sign-in. */
  const checkPasskeys = async (userId: string, accessToken: string) => {
    // As many as a person can have, so there is no second page.
    const command = new ListWebAuthnCredentialsCommand({
      AccessToken: accessToken,
      MaxResults: 20,
    });
    try {
      await followCognito(db, userId, async () => {
        // Well inside the function's own timeout, past which the spent code would give no cookie.
        const limit = { abortSignal: AbortSignal.timeout(2000) };
        const { Credentials = [] } = await idp.send(command, limit);
        return Credentials.map((key) => ({ id: key.CredentialId!, addedAt: key.CreatedAt! }));
      });
    } catch (err) {
      console.error('the passkeys were not checked', rootCause(err));
    }
  };

  const signedIn = async (event: ApiEvent, username: string, tokens?: AuthenticationResultType) => {
    if (!tokens?.AccessToken) throw new Error('Cognito answered without an access token');
    const user = {
      userId: claimsOf(z.object({ sub: z.guid() }), tokens.AccessToken).sub,
      email: username,
    };
    const holder = { ...user, accessToken: tokens.AccessToken };
    const session = await createSession(db, holder, now(), sessionIdIn(event));
    await checkPasskeys(user.userId, tokens.AccessToken);
    // Only a sign-in and a sign-out write the cookie every tab shares; the table ends it (Auth).
    const cookie = cookieOf(SESSION, session.id, LONGEST / 1000);
    return answer(200, { ...user, expiresAt: session.expiresAt }, [cookie]);
  };

  const respond = async (
    event: ApiEvent,
    name: 'EMAIL_OTP' | 'WEB_AUTHN',
    body: { email: string; challenge: string },
    proof: Record<string, string>,
  ) => {
    if (!allowed(body.email)) {
      throw new Refusal(name === 'EMAIL_OTP' ? 'auth.codeWrong' : 'auth.passkeyRefused');
    }
    const command = new RespondToAuthChallengeCommand({
      ClientId: client,
      ChallengeName: name,
      Session:
        name === 'EMAIL_OTP' ? await openChallenge(body.email, body.challenge) : body.challenge,
      ChallengeResponses: { ...(await identified(body.email)), ...proof },
    });
    const { AuthenticationResult } = await idp.send(command).catch((err: unknown) => {
      throw refusedAs(err, name === 'EMAIL_OTP' ? CODE_REFUSALS : PASSKEY_REFUSALS);
    });
    return signedIn(event, body.email, AuthenticationResult);
  };

  /** The return page on the origin that asks, which a browser names on every POST. */
  const callbackOf = (event: ApiEvent) => {
    const found = callbacks.find((url) => new URL(url).origin === event.headers.origin);
    if (!found) throw new Refusal('auth.requestInvalid');
    return found;
  };

  /** Cognito's token endpoint, which no SDK command covers. */
  const redeem = async (code: string, verifier: string, callback: string) => {
    const res = await fetch(`https://${domain}/oauth2/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${btoa(`${client}:${await secret()}`)}` },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client,
        code,
        redirect_uri: callback,
        code_verifier: verifier,
      }),
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json()) as { error?: string };
    if (res.ok) return CodeTokens.parse(body);
    if (body.error === 'invalid_grant') throw new Refusal('auth.googleRefused');
    throw new Error(`the token endpoint answered ${res.status} ${body.error}`);
  };

  const sessionIn = async (event: ApiEvent) => {
    const id = sessionIdIn(event);
    const session = id && (await readSession(db, id, now()));
    if (!id || !session) throw new Refusal('auth.sessionExpired');
    return { id, ...session };
  };
  /** Who is signed in, with the token what follows takes to Cognito. */
  const tokenIn = async (event: ApiEvent) => {
    const { userId, accessToken } = await sessionIn(event);
    if (!accessToken) throw new Refusal('auth.signInAgain');
    return { userId, accessToken };
  };

  const routes: Record<string, (event: ApiEvent) => Promise<ApiResult>> = {
    'POST /auth/code/start': async (event) => {
      const body = bodyOf(StartBody, event);
      // Answered here: for an address it does not know, Cognito picks a challenge at random.
      if (!allowed(body.email)) return codeChallenge(body.email, MADE_UP);
      const full = await takeCode(db, await secret(), body.email, now());
      if (full) throw new Refusal(full === 'day' ? 'auth.codesUsedUp' : 'auth.tooManyAttempts');
      // New or known, an address gets one answer, so it does not tell which it was.
      if (!(await hasAccount(body.email))) {
        if (!(await takeAccount(db, now()))) return codeChallenge(body.email, MADE_UP);
        const create = new AdminCreateUserCommand({
          UserPoolId: pool,
          Username: body.email,
          UserAttributes: [{ Name: 'email', Value: body.email }],
          MessageAction: 'SUPPRESS',
        });
        await idp.send(create).catch((err: unknown) => {
          // Another request for the address got there first.
          if ((err as Error).name !== 'UsernameExistsException') throw refusedAs(err, {});
        });
      }
      const asked = await initiate(body.email, 'EMAIL_OTP');
      if (!asked) throw new Error('Cognito offered no email code');
      return codeChallenge(body.email, asked.Session!);
    },
    'POST /auth/code/verify': async (event) => {
      const body = bodyOf(CodeBody, event);
      return respond(event, 'EMAIL_OTP', body, { EMAIL_OTP_CODE: body.code });
    },
    'POST /auth/passkey/start': async (event) => {
      const asked = await initiate(bodyOf(StartBody, event).email, 'WEB_AUTHN');
      const options = asked?.ChallengeParameters?.CREDENTIAL_REQUEST_OPTIONS;
      if (!asked || !options) throw new Refusal('auth.passkeyRefused');
      return answer(200, { challenge: asked.Session, options: JSON.parse(options) });
    },
    'POST /auth/passkey/verify': async (event) => {
      const body = bodyOf(PasskeyBody, event);
      return respond(event, 'WEB_AUTHN', body, { CREDENTIAL: JSON.stringify(body.credential) });
    },
    'POST /auth/passkey/register/start': async (event) => {
      const { accessToken } = await tokenIn(event);
      const command = new StartWebAuthnRegistrationCommand({ AccessToken: accessToken });
      const started = await idp.send(command).catch((err: unknown) => {
        throw refusedAs(err, REGISTRATION_REFUSALS);
      });
      return answer(200, { options: started.CredentialCreationOptions });
    },
    'POST /auth/passkey/register/verify': async (event) => {
      const body = bodyOf(RegistrationBody, event);
      const { userId, accessToken } = await tokenIn(event);
      const command = new CompleteWebAuthnRegistrationCommand({
        AccessToken: accessToken,
        Credential: body.credential as CompleteWebAuthnRegistrationCommandInput['Credential'],
      });
      await idp.send(command).catch((err: unknown) => {
        throw refusedAs(err, REGISTRATION_REFUSALS);
      });
      const { id } = body.credential;
      const device = deviceOf(event.headers['user-agent']);
      const key = { id, aaguid: aaguidOf(body.credential), device };
      // The key already signs in, so it is no failure: the next sign-in lists it.
      await addPasskey(db, userId, key, now()).catch((err: unknown) => {
        console.error('a passkey was not listed', rootCause(err));
      });
      return answer(204);
    },
    'GET /auth/passkeys': async (event) => {
      const id = sessionIdIn(event);
      const userId = id && (await userOf(db, id, now()));
      if (!userId) throw new Refusal('auth.sessionExpired');
      return answer(200, { passkeys: await listPasskeys(db, userId) });
    },
    'POST /auth/passkey/delete': async (event) => {
      const { id } = bodyOf(DeleteBody, event);
      const { userId, accessToken } = await tokenIn(event);
      if (!(await hasPasskey(db, userId, id))) throw new Refusal('auth.passkeyUnknown');
      const command = new DeleteWebAuthnCredentialCommand({
        AccessToken: accessToken,
        CredentialId: id,
      });
      await idp.send(command).catch((err: unknown) => {
        // Gone already: an earlier delete stopped before the list was written.
        if ((err as Error).name === 'ResourceNotFoundException') return;
        throw refusedAs(err, { NotAuthorizedException: 'auth.signInAgain' });
      });
      await removePasskeys(db, userId, [id]);
      return answer(204);
    },
    'POST /auth/google/start': async (event) => {
      const [state, verifier] = [1, 2].map(() => randomBytes(32).toString('base64url'));
      const url = new URL(`https://${domain}/oauth2/authorize`);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: client,
        redirect_uri: callbackOf(event),
        // Named, so Cognito sends the browser straight on and shows no page of its own.
        identity_provider: 'Google',
        // The last scope is what registering a passkey takes.
        scope: 'openid email aws.cognito.signin.user.admin',
        // Without it a sign-out is followed by the same account, unasked.
        prompt: 'select_account',
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      return answer(200, { url: url.href }, [cookieOf(FLOW, `${state}.${verifier}`, FLOW_SECONDS)]);
    },
    'POST /auth/google/verify': async (event) => {
      const body = bodyOf(GoogleBody, event);
      if ('error' in body) {
        // The linking trigger's key, which Cognito wraps in a sentence (pre-signup.ts).
        const why = body.error_description ?? '';
        const key = /auth\.(emailUnverified|unavailable)/.exec(why)?.[0];
        if (key === 'auth.emailUnverified') throw new Refusal(key);
        if (key) throw new Error('the linking trigger failed');
        // Without the person's Google id and address, which Cognito may put there (R-NFR-6).
        // Cut before the pattern runs: its time grows with the square of the length.
        const said = `${body.error} ${why}`.slice(0, 1_000);
        const safe = said.replace(/\d{6,}|\S+@\S+/g, '…').slice(0, 200);
        console.warn('a Google sign-in came back without a code:', safe);
        throw new Refusal('auth.googleRefused');
      }
      const [state, verifier] = cookieIn(event, FLOW)?.split('.') ?? [];
      if (!verifier || body.state !== state) throw new Refusal('auth.googleRefused');
      const tokens = await redeem(body.code, verifier, callbackOf(event));
      const google = claimsOf(GoogleClaims, tokens.id_token);
      if (!google.email_verified) throw new Refusal('auth.emailUnverified');
      // The trigger asks only at an account's first Google sign-in.
      if (!allowed(google.email)) throw new Refusal('auth.googleRefused');
      const res = await signedIn(event, google.email, { AccessToken: tokens.access_token });
      return { ...res, cookies: [...(res.cookies ?? []), cookieOf(FLOW, '', 0)] };
    },
    'GET /auth/session': async (event) => {
      const { userId, email, expiresAt } = await sessionIn(event);
      return answer(200, { userId, email, expiresAt });
    },
    'POST /auth/sign-out': async (event) => {
      const id = sessionIdIn(event);
      if (id) await endSession(db, id);
      return answer(204, undefined, CLEARED);
    },
  };

  return async (event: ApiEvent): Promise<ApiResult> => {
    try {
      if (isForgeable(event)) throw new Refusal('auth.requestInvalid');
      return await routes[event.routeKey](event);
    } catch (err) {
      const { key } = err instanceof Refusal ? err : new Refusal('auth.unavailable');
      if (!(err instanceof Refusal)) console.error(event.routeKey, rootCause(err));
      return answer(REFUSALS[key], { error: key });
    }
  };
};

// Outside the handler, so an execution environment reads the secret once.
const idp = new CognitoIdentityProviderClient({});
const pool = process.env.USER_POOL_ID!;
const client = process.env.USER_POOL_CLIENT_ID!;
const secret = secretOf(idp, pool, client);
const domain = process.env.AUTH_DOMAIN!;
const allowed = allowListOf(process.env.ALLOWED_EMAILS);

export const handler = async (event: ApiEvent) => {
  const db = drizzle({ connection: { host: process.env.DSQL_ENDPOINT!, user: 'relay' } });
  try {
    const callbacks = process.env.AUTH_CALLBACKS!.split(',');
    const deps = {
      idp,
      db,
      pool,
      client,
      secret,
      now: Date.now,
      domain,
      callbacks,
      allowed,
      fetch,
    };
    return await createRelay(deps)(event);
  } finally {
    await db.$client.end();
  }
};
