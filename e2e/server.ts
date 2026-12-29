// The production build and the repo's own handlers on one origin, as on dev, over a database that
// lives as long as the run. DSQL, API Gateway and Cognito are not here.
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { createRelay } from '../infra/src/auth';
import { SESSION, cookieOf, type ApiEvent, type ApiResult } from '../infra/src/http';
import { applyMigrations } from '../infra/src/migrate';
import { createOps } from '../infra/src/ops';
import { createSession } from '../infra/src/sessions';

// Beside Expo's 3481 and the web dev server's 3482.
const PORT = 3483;
export const ORIGIN = `http://localhost:${PORT}`;

const path = (to: string) => fileURLToPath(new URL(to, import.meta.url));

async function eventOf(request: IncomingMessage, pathname: string): Promise<ApiEvent> {
  const [, homeId, part] = /^\/homes\/([^/]+)\/(\w+)$/.exec(pathname) ?? [];
  return {
    routeKey: `${request.method} ${homeId ? `/homes/{homeId}/${part}` : pathname}`,
    headers: request.headers as ApiEvent['headers'],
    cookies: request.headers.cookie?.split('; '),
    pathParameters: { homeId },
    body: await text(request),
  };
}

function send(response: ServerResponse, { statusCode, headers, cookies = [], body }: ApiResult) {
  response.writeHead(statusCode, { ...headers, 'set-cookie': cookies }).end(body);
}

/** Starts it, and answers with how to stop it. */
export async function serve() {
  const pglite = new PGlite();
  // PGlite stands in for DSQL, as in infra's own tests.
  const db = drizzle(pglite) as never;
  await applyMigrations(db, path('../infra/migrations'));

  const nobody = () => Promise.reject(new Error('the run asks nobody outside this machine'));
  const relay = createRelay({
    idp: { send: nobody },
    db,
    pool: '',
    client: '',
    secret: nobody,
    now: Date.now,
    domain: '',
    callbacks: [],
    allowed: () => true,
    fetch: nobody,
  });
  const ops = createOps({ db, now: Date.now });

  /** In the place of a sign-in, which needs Cognito: a session for whoever is named. */
  async function enter(userId: string): Promise<ApiResult> {
    const user = { userId, email: `${userId}@example.com`, accessToken: 'token' };
    const { id } = await createSession(db, user, Date.now());
    return {
      statusCode: 200,
      headers: { 'content-type': 'text/html' },
      cookies: [cookieOf(SESSION, id, 3600)],
      body: '<!doctype html><title>Signed in</title>',
    };
  }

  const server = await preview({
    root: path('../apps/web'),
    // The app's own config passes the API's paths on to dev, where the owner's home is.
    configFile: false,
    logLevel: 'warn',
    preview: { port: PORT, strictPort: true },
    plugins: [
      {
        name: 'renuix-api',
        configurePreviewServer({ middlewares }) {
          middlewares.use(async (request, response, next) => {
            const { pathname } = new URL(request.url!, ORIGIN);
            if (pathname.startsWith('/enter/')) send(response, await enter(pathname.slice(7)));
            else if (pathname.startsWith('/auth/'))
              send(response, await relay(await eventOf(request, pathname)));
            else if (/^\/(homes|mutations)(\/|$)/.test(pathname))
              send(response, await ops(await eventOf(request, pathname)));
            else next();
          });
        },
      },
    ],
  });
  return async () => {
    await server.close();
    await pglite.close();
  };
}
