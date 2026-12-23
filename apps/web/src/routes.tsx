import {
  Outlet,
  createLink,
  createRootRoute,
  createRoute,
  lazyRouteComponent,
  redirect,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import * as z from 'zod';
import { useMyHome } from './home/use-home';
import type { Dict } from './i18n/messages';
import { useT } from './i18n/use-t';
import { Link } from './parts/link';
import { Empty } from './parts/states';
import { theme, useChosen } from './preferences';
import { Screen } from './shell/screen';
import { Shell } from './shell/shell';
import { levelsAt } from './shell/way';

// Every address of the app [Web stack]. The API's own are taken: /auth/, /homes and /mutations.

/** What is wrong in an address is dropped, and the page opens without it. A default is not written. */
const oneOf = <const Value extends string>(...values: Value[]) =>
  z.enum(values).optional().catch(undefined);
const id = z.string().optional().catch(undefined);

const root = createRootRoute({
  component: function Root() {
    const chosen = useChosen(theme);
    useEffect(() => {
      if (chosen) document.documentElement.dataset.theme = chosen;
      else delete document.documentElement.dataset.theme;
    }, [chosen]);
    return <Outlet />;
  },
  notFoundComponent: () => (
    <Shell>
      <Unknown />
    </Shell>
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

/** A screen that is its title alone until its own issue fills it in (#18). */
const titled = (name: (t: Dict) => string) =>
  function Titled() {
    return <Screen name={name(useT())} />;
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
  component: titled((t) => t.nav.supplies),
});

const roomsRoute = createRoute({
  getParentRoute: () => shell,
  path: '/rooms',
  component: titled((t) => t.nav.rooms),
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
    return <Screen name={isThere ? state.nodes[nodeId]!.value.name : t.place} />;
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

const behindHome = <const Path extends string>(path: Path, name: (t: Dict) => string) =>
  createRoute({ getParentRoute: () => shell, path, component: titled(name) });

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
  shell.addChildren([
    suppliesRoute,
    roomsRoute,
    levelRoute,
    historyRoute,
    behindHome('/home', (t) => t.nav.home),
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
