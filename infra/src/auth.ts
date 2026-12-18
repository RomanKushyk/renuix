// `/auth/*`: the only holder of a Cognito token, and of the client secret that obtains one (Auth).
import { createHmac } from 'node:crypto';
import { drizzle } from '@aws/aurora-dsql-drizzle';
import {
  AdminCreateUserCommand,
  CognitoIdentityProviderClient,
  CompleteWebAuthnRegistrationCommand,
  DescribeUserPoolClientCommand,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  StartWebAuthnRegistrationCommand,
  type AuthenticationResultType,
  type CompleteWebAuthnRegistrationCommandInput,
} from '@aws-sdk/client-cognito-identity-provider';
import { z } from 'zod';
import { createSession, endSession, readSession, rootCause, type SessionDb } from './sessions';

/** What the relay reads of an API Gateway HTTP API event, payload format 2.0. */
export type ApiEvent = {
  routeKey: string;
  headers: Record<string, string | undefined>;
  cookies?: string[];
  body?: string;
  isBase64Encoded?: boolean;
};
type ApiResult = {
  statusCode: number;
  headers: Record<string, string>;
  cookies?: string[];
  body?: string;
};
export type IdentityClient = Pick<CognitoIdentityProviderClient, 'send'>;

const COOKIE = '__Host-Http-session';
const cookieOf = (value: string, seconds: number) =>
  `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
const CLEARED = [cookieOf('', 0)];
const sessionIdIn = (event: ApiEvent) =>
  event.cookies?.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || undefined;

const answer = (statusCode: number, body?: object, cookies?: string[]): ApiResult => ({
  statusCode,
  headers: { 'cache-control': 'no-store', ...(body && { 'content-type': 'application/json' }) },
  ...(cookies && { cookies }),
  ...(body && { body: JSON.stringify(body) }),
});

/** Every refusal, by the key the client translates. */
const REFUSALS = {
  'auth.requestInvalid': 400,
  'auth.codeWrong': 401,
  'auth.codeExpired': 401,
  'auth.passkeyRefused': 401,
  'auth.sessionExpired': 401,
  'auth.signInAgain': 403,
  'auth.tooManyAttempts': 429,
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

const bodyOf = <T>(schema: z.ZodType<T>, event: ApiEvent): T => {
  try {
    const text = event.isBase64Encoded
      ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
      : (event.body ?? '');
    return schema.parse(JSON.parse(text));
  } catch {
    throw new Refusal('auth.requestInvalid');
  }
};

/** A claim of a token Cognito has just answered with over TLS, so its signature is not checked. */
const subjectOf = (jwt: string) =>
  z
    .object({ sub: z.guid() })
    .parse(JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'))).sub;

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
  db: SessionDb;
  pool: string;
  client: string;
  secret: () => Promise<string>;
  now: () => number;
}) => {
  const { idp, db, pool, client, secret, now } = deps;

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
      throw refusedAs(err, {});
    });
    return asked.ChallengeName === preferred && asked.Session ? asked : undefined;
  };

  const signedIn = async (event: ApiEvent, username: string, tokens?: AuthenticationResultType) => {
    if (!tokens?.AccessToken) throw new Error('Cognito answered without an access token');
    const user = { userId: subjectOf(tokens.AccessToken), email: username };
    const at = now();
    const holder = { ...user, accessToken: tokens.AccessToken };
    const session = await createSession(db, holder, at, sessionIdIn(event));
    return sessionAnswer(session.id, { ...user, expiresAt: session.expiresAt }, at);
  };
  const sessionAnswer = (
    id: string,
    { userId, email, expiresAt }: { userId: string; email: string; expiresAt: Date },
    at: number,
  ) => {
    const seconds = Math.floor((expiresAt.getTime() - at) / 1000);
    return answer(200, { userId, email, expiresAt }, [cookieOf(id, seconds)]);
  };

  const respond = async (
    event: ApiEvent,
    name: 'EMAIL_OTP' | 'WEB_AUTHN',
    body: { email: string; challenge: string },
    proof: Record<string, string>,
  ) => {
    const command = new RespondToAuthChallengeCommand({
      ClientId: client,
      ChallengeName: name,
      Session: body.challenge,
      ChallengeResponses: { ...(await identified(body.email)), ...proof },
    });
    const { AuthenticationResult } = await idp.send(command).catch((err: unknown) => {
      throw refusedAs(err, name === 'EMAIL_OTP' ? CODE_REFUSALS : PASSKEY_REFUSALS);
    });
    return signedIn(event, body.email, AuthenticationResult);
  };

  const sessionIn = async (event: ApiEvent) => {
    const id = sessionIdIn(event);
    const session = id && (await readSession(db, id, now()));
    if (!id || !session) throw new Refusal('auth.sessionExpired');
    return { id, ...session };
  };
  const accessTokenIn = async (event: ApiEvent) => {
    const { accessToken } = await sessionIn(event);
    if (!accessToken) throw new Refusal('auth.signInAgain');
    return accessToken;
  };

  const routes: Record<string, (event: ApiEvent) => Promise<ApiResult>> = {
    'POST /auth/code/start': async (event) => {
      const body = bodyOf(StartBody, event);
      // New or known, an address takes one path, so the answer does not tell which it was.
      const create = new AdminCreateUserCommand({
        UserPoolId: pool,
        Username: body.email,
        UserAttributes: [{ Name: 'email', Value: body.email }],
        MessageAction: 'SUPPRESS',
      });
      await idp.send(create).catch((err: unknown) => {
        if ((err as Error).name !== 'UsernameExistsException') throw refusedAs(err, {});
      });
      const asked = await initiate(body.email, 'EMAIL_OTP');
      if (!asked) throw new Error('Cognito offered no email code');
      return answer(200, { challenge: asked.Session });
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
      const command = new StartWebAuthnRegistrationCommand({
        AccessToken: await accessTokenIn(event),
      });
      const started = await idp.send(command).catch((err: unknown) => {
        throw refusedAs(err, REGISTRATION_REFUSALS);
      });
      return answer(200, { options: started.CredentialCreationOptions });
    },
    'POST /auth/passkey/register/verify': async (event) => {
      const body = bodyOf(RegistrationBody, event);
      const command = new CompleteWebAuthnRegistrationCommand({
        AccessToken: await accessTokenIn(event),
        Credential: body.credential as CompleteWebAuthnRegistrationCommandInput['Credential'],
      });
      await idp.send(command).catch((err: unknown) => {
        throw refusedAs(err, REGISTRATION_REFUSALS);
      });
      return answer(204);
    },
    'GET /auth/session': async (event) => {
      const session = await sessionIn(event);
      return sessionAnswer(session.id, session, now());
    },
    'POST /auth/sign-out': async (event) => {
      const id = sessionIdIn(event);
      if (id) await endSession(db, id);
      return answer(204, undefined, CLEARED);
    },
  };

  return async (event: ApiEvent): Promise<ApiResult> => {
    try {
      // RFC 10017 §6.1.3.3.2: a page of another origin cannot send it without a preflight.
      const isPost = event.routeKey.startsWith('POST ');
      if (isPost && event.headers['x-csrf'] !== '1') throw new Refusal('auth.requestInvalid');
      return await routes[event.routeKey](event);
    } catch (err) {
      const { key } = err instanceof Refusal ? err : new Refusal('auth.unavailable');
      if (!(err instanceof Refusal)) console.error(event.routeKey, rootCause(err));
      const cookies = key === 'auth.sessionExpired' ? CLEARED : undefined;
      return answer(REFUSALS[key], { error: key }, cookies);
    }
  };
};

// Outside the handler, so an execution environment reads the secret once.
const idp = new CognitoIdentityProviderClient({});
const pool = process.env.USER_POOL_ID!;
const client = process.env.USER_POOL_CLIENT_ID!;
const secret = secretOf(idp, pool, client);

export const handler = async (event: ApiEvent) => {
  const db = drizzle({ connection: { host: process.env.DSQL_ENDPOINT!, user: 'relay' } });
  try {
    return await createRelay({ idp, db, pool, client, secret, now: Date.now })(event);
  } finally {
    await db.$client.end();
  }
};
