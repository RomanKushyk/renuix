import {
  Outlet,
  createLink,
  createRootRouteWithContext,
  createRoute,
  lazyRouteComponent,
  redirect,
  useMatches,
  useRouter,
} from '@tanstack/react-router';
import type { QueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import * as z from 'zod';
import { FirstHome } from './first-home/first-home';
import { NoRooms } from './first-home/no-rooms';
import { useMyHome } from './home/use-home';
import type { Dict } from './i18n/messages';
import { useT } from './i18n/use-t';
import { Link } from './parts/link';
import { Empty, NotLoaded } from './parts/states';
import { theme, useChosen } from './preferences';
import {
  arrived,
  leftWayIn,
  placeFor,
  useArea,
  usePersonId,
  useSignInAgain,
  useSignInAnew,
} from './session';
import { Screen } from './shell/screen';
import { Shell } from './shell/shell';
import { areaOf, levelsAt } from './shell/way';
import { EnterCode } from './sign-in/enter-code';
import { OfferPasskey } from './sign-in/offer-passkey';
import { Surface } from './sign-in/surface';
import { FromGoogle, WaysIn } from './sign-in/ways-in';
import { Supplies } from './supplies/supplies';

// Every address of the app [Web stack]. The API's own are taken: /auth/, /homes and /mutations.

/** What is wrong in an address is dropped, and the page opens without it. A default is not written. */
const oneOf = <const Value extends string>(...values: Value[]) =>
  z.enum(values).optional().catch(undefined);
const id = z.string().optional().catch(undefined);

const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // Nobody gets past without a session and a home, nor back to where those are got
  // [Sign-in and settings].
  beforeLoad: ({ context: { queryClient }, location }) => {
    if (location.pathname === '/specimen') return;
    const href = placeFor(queryClient, location);
    if (href !== null) throw redirect({ href, replace: true });
  },
  component: function Root() {
    const chosen = useChosen(theme);
    useEffect(() => {
      if (chosen) document.documentElement.dataset.theme = chosen;
      else delete document.documentElement.dataset.theme;
    }, [chosen]);
    return <Gate />;
  },
  notFoundComponent: () => (
    <Shell>
      <Unknown />
    </Shell>
  ),
});

/** Until it is known who may be here nothing new is drawn, so no screen passes by, and once it is, or
 *  has changed, the address is judged anew [Sign-in and settings]. */
function Gate() {
  const t = useT();
  // What is drawn, not where the page is going: that is known before its screen is.
  const pathname = useMatches({ select: (matches) => matches.at(-1)!.pathname.replace(/\/$/, '') });
  const here = areaOf(pathname);
  const { area, error, again } = useArea(pathname);
  const signInAnew = useSignInAnew();
  // Held once a screen is drawn: it stands until the next one takes its place.
  const [isDrawn, setDrawn] = useState(false);
  const isIn = area === 'app' && here === 'app';
  useEffect(() => {
    if (isIn) arrived();
  }, [isIn]);
  useEffect(() => {
    if (here !== 'sign-in') leftWayIn();
  }, [here]);

  if (pathname === '/specimen') return <Outlet />;
  if (error) {
    // The screen that stood is not to pass by again on the way to the next.
    if (isDrawn) setDrawn(false);
    return (
      <Surface>
        <title>{t.name}</title>
        <NotLoaded
          error={error}
          older={false}
          bare
          onStep={error === 'auth.sessionExpired' ? () => void signInAnew() : again}
        />
      </Surface>
    );
  }
  // The first home and the offer stand on the list of homes, and another person's is not read yet.
  if (area === undefined)
    return isDrawn && (here === 'sign-in' || here === 'app') ? <Outlet /> : <title>{t.name}</title>;
  const isElsewhere = area !== here;
  if (!isElsewhere && !isDrawn) setDrawn(true);
  return (
    <>
      {(isDrawn || !isElsewhere) && <Outlet />}
      {/* Anew for each area: it may change again before the screen of the last one is drawn. */}
      {isElsewhere && <Move key={area} />}
    </>
  );
}

/** The root's `beforeLoad` once more. */
function Move() {
  const router = useRouter();
  useEffect(() => void router.invalidate(), [router]);
  return null;
}

const signIn = createRoute({
  getParentRoute: () => root,
  path: '/sign-in',
  component: () => (
    <Surface>
      <Outlet />
    </Surface>
  ),
});
const waysIn = createRoute({
  getParentRoute: () => signIn,
  path: '/',
  component: () => <WaysIn />,
});
const toWaysIn = () => redirect({ to: '/sign-in', replace: true });
const fromGoogle = createRoute({
  getParentRoute: () => signIn,
  path: '/google',
  // Held by the route: while the screen leaves, the address is already the next one's.
  beforeLoad: ({ location: { searchStr } }) => {
    if (!searchStr) throw toWaysIn();
    return { carried: searchStr };
  },
  component: function Google() {
    return <FromGoogle carried={fromGoogle.useRouteContext().carried} />;
  },
});
const noWayIn = createRoute({
  getParentRoute: () => signIn,
  path: '$',
  beforeLoad: () => {
    throw toWaysIn();
  },
});
const enterCode = createRoute({
  getParentRoute: () => signIn,
  path: '/code',
  beforeLoad: ({ location: { state } }) => {
    if (!state.code) throw toWaysIn();
    return { sent: state.code };
  },
  component: function Code() {
    return <EnterCode sent={enterCode.useRouteContext().sent} />;
  },
});

const firstHome = createRoute({
  getParentRoute: () => root,
  path: '/first-home',
  component: function FirstHomeOfOne() {
    return (
      <Surface>
        <FirstHome key={usePersonId()} />
      </Surface>
    );
  },
});

const offer = createRoute({
  getParentRoute: () => root,
  path: '/passkey',
  component: () => (
    <Surface>
      <OfferPasskey />
    </Surface>
  ),
});

const shell = createRoute({
  getParentRoute: () => root,
  id: 'shell',
  component: () => (
    <Shell>
      <Outlet />
    </Shell>
  ),
});

const start = createRoute({
  getParentRoute: () => root,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/supplies', replace: true });
  },
});

/** A session that ended, said where the home was read. A screen says it itself once it is built (#18). */
function Ended() {
  const { homes } = useMyHome().reads;
  const signInAgain = useSignInAgain();
  return (
    homes.error === 'auth.sessionExpired' && (
      <NotLoaded error={homes.error} older={homes.known} onStep={signInAgain} />
    )
  );
}

/** A screen that is its title alone until its own issue fills it in (#18). */
const titled = (name: (t: Dict) => string, whole?: ReactNode) =>
  function Titled() {
    return (
      <Screen name={name(useT())}>
        <Ended />
        {whole}
      </Screen>
    );
  };

const suppliesRoute = createRoute({
  getParentRoute: () => shell,
  path: '/supplies',
  validateSearch: z.object({
    show: oneOf('overdue', 'in30days', 'noSpare'),
    room: id,
    by: oneOf('room', 'none'),
    item: id,
  }),
  component: function SuppliesOfHome() {
    return <Supplies search={suppliesRoute.useSearch()} />;
  },
});

const roomsRoute = createRoute({
  getParentRoute: () => shell,
  path: '/rooms',
  component: titled((t) => t.nav.rooms, <NoRooms of="rooms" />),
});

/** A room or a level: a place that is moved to another room keeps its address. */
const levelRoute = createRoute({
  getParentRoute: () => shell,
  path: '/rooms/$nodeId',
  validateSearch: z.object({ by: oneOf('place', 'none'), item: id }),
  component: function Level() {
    const t = useT();
    const { state, reads } = useMyHome();
    const nodeId = levelRoute.useParams().nodeId;
    const isThere = levelsAt(state, `/rooms/${nodeId}`) !== null;
    if (!isThere && !reads.nodes.known && !reads.nodes.error && !reads.homes.error)
      return <title>{t.name}</title>;
    return (
      <Screen name={isThere ? state.nodes[nodeId]!.value.name : t.place}>
        <Ended />
      </Screen>
    );
  },
});

const historyRoute = createRoute({
  getParentRoute: () => shell,
  path: '/history',
  validateSearch: z.object({
    year: z.int().optional().catch(undefined),
    room: id,
    about: id,
    by: oneOf('month'),
  }),
  component: titled((t) => t.nav.history),
});

const behindHome = <const Path extends string>(
  path: Path,
  name: (t: Dict) => string,
  whole?: ReactNode,
) => createRoute({ getParentRoute: () => shell, path, component: titled(name, whole) });

/** The shared parts in every state. Its import stands in the condition, or a build would hold it. */
const onDevServer = import.meta.env.DEV
  ? [
      createRoute({
        getParentRoute: () => root,
        path: '/specimen',
        component: lazyRouteComponent(() => import('./specimen'), 'Specimen'),
      }),
    ]
  : [];

export const routeTree = root.addChildren([
  start,
  signIn.addChildren([waysIn, fromGoogle, enterCode, noWayIn]),
  firstHome,
  offer,
  shell.addChildren([
    suppliesRoute,
    roomsRoute,
    levelRoute,
    historyRoute,
    behindHome('/home', (t) => t.nav.home, <NoRooms of="supplies" />),
    behindHome('/home/coefficients', (t) => t.coefficients),
    behindHome('/home/settings', (t) => t.settings.name),
    behindHome('/home/settings/home', (t) => t.settings.home),
    behindHome('/home/settings/appearance', (t) => t.settings.appearance),
    behindHome('/home/settings/account', (t) => t.settings.account),
    behindHome('/home/settings/data', (t) => t.settings.data),
  ]),
  ...onDevServer,
]);

const RouteLink = createLink(Link);

function Unknown() {
  const { unknown } = useT();
  return (
    <Screen name={unknown.title}>
      <Empty text={unknown.text}>
        <RouteLink to="/supplies">{unknown.toSupplies}</RouteLink>
      </Empty>
    </Screen>
  );
}
