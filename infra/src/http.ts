// What every handler behind the HTTP API shares: the event it reads, the answer it gives, and the
// session cookie (Auth).

/** What a handler reads of an API Gateway HTTP API event, payload format 2.0. */
export type ApiEvent = {
  routeKey: string;
  headers: Record<string, string | undefined>;
  cookies?: string[];
  pathParameters?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
};
export type ApiResult = {
  statusCode: number;
  headers: Record<string, string>;
  cookies?: string[];
  body?: string;
};

export const cookieOf = (name: string, value: string, seconds: number) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
export const cookieIn = (event: ApiEvent, name: string) =>
  event.cookies?.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) || undefined;

export const SESSION = '__Host-Http-session';
export const CLEARED = [cookieOf(SESSION, '', 0)];
export const sessionIdIn = (event: ApiEvent) => cookieIn(event, SESSION);

export const answer = (statusCode: number, body?: object, cookies?: string[]): ApiResult => ({
  statusCode,
  headers: { 'cache-control': 'no-store', ...(body && { 'content-type': 'application/json' }) },
  ...(cookies && { cookies }),
  ...(body && { body: JSON.stringify(body) }),
});

/** RFC 10017 §6.1.3.3.2: a page of another origin cannot send the header without a preflight. */
export const isForgeable = (event: ApiEvent) =>
  event.routeKey.startsWith('POST ') && event.headers['x-csrf'] !== '1';

/** The body's JSON; throws when it is not JSON. */
export const jsonIn = (event: ApiEvent): unknown =>
  JSON.parse(
    event.isBase64Encoded
      ? Buffer.from(event.body ?? '', 'base64').toString('utf8')
      : (event.body ?? ''),
  );
