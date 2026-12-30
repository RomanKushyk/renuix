import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { layout } from '@renuix/theme';
import { type RouterHistory, RouterProvider, createRouter } from '@tanstack/react-router';
import { myHomeNow } from './home/use-home';
import { isWindowFrom } from './parts/window';
import { routeTree } from './routes';
import { isInSettings, wayOf } from './shell/way';
import { PASSKEYS_HERE } from './sign-in/passkeys';

/** Whether two addresses differ in the open item alone. */
function isSameList(...hrefs: [string, string]) {
  const [one, other] = hrefs.map((href) => {
    const { searchParams } = new URL(href, window.location.origin);
    searchParams.delete('item');
    return searchParams.toString();
  });
  return one === other;
}

/** From one tab of settings to another only what is under them changes [Sign-in and settings]. */
const isTabChange = (from: string, to: string) =>
  isInSettings(from, to) && isWindowFrom(layout.wideFrom);

/** One for the life of the page: the changes not sent yet are kept by the query client. */
export function createApp(history?: RouterHistory) {
  const queryClient = new QueryClient();
  void queryClient.prefetchQuery(PASSKEYS_HERE);
  let scrolled = 0;
  let roomsScrolled = 0;
  let listScrolled = 0;
  const rooms = () => document.querySelector('[data-rooms]');

  const router = createRouter({
    routeTree,
    context: { queryClient },
    history,
    notFoundMode: 'root',
    caseSensitive: true,
    // A slash at the end is read as none, or nothing would be marked as open. A redirect cannot drop
    // it: to the router the two are one address.
    rewrite: {
      input({ url }) {
        url.pathname = url.pathname.replace(/\/+$/, '');
        return url;
      },
    },
    scrollRestoration: true,
    // Without types the router cannot leave a filter or an opened item out, so nothing moves there.
    defaultViewTransition: !!window.CSS?.supports('selector(:active-view-transition-type(a))') && {
      types({ fromLocation, toLocation, pathChanged }) {
        // The first page, a filter and an opened item change nothing around them.
        if (!fromLocation || !pathChanged) return false;
        if (isTabChange(fromLocation.pathname, toLocation.pathname)) return false;
        scrolled = window.scrollY;
        const way = wayOf(myHomeNow(queryClient), fromLocation.pathname, toLocation.pathname);
        return way ? [way] : [];
      },
    },
  });

  // Back or Forward, for which the router scrolls. After a press it does not, and asking the page where
  // it is would have it laid out once more before the card is drawn.
  let isTraversed = false;
  router.history.subscribe(({ action: { type } }) => {
    isTraversed = type !== 'PUSH' && type !== 'REPLACE';
  });

  let isFirst = true;
  // A place has its title only once the home is read.
  const forTitle = new MutationObserver(() => {
    const title = document.querySelector<HTMLElement>('main h1');
    if (!title) return;
    forTitle.disconnect();
    if (document.activeElement === document.body) title.focus({ preventScroll: true });
  });
  router.subscribe('onBeforeLoad', () => {
    forTitle.disconnect();
    isFirst = !document.querySelector('main');
    roomsScrolled = rooms()?.scrollTop ?? 0;
    listScrolled = window.scrollY;
  });
  router.subscribe('onRendered', ({ fromLocation, toLocation, pathChanged }) => {
    if (!fromLocation) return;
    // Back scrolls whatever had been scrolled, and the sidebar is to stay still.
    const list = rooms();
    if (list) list.scrollTop = roomsScrolled;
    if (!pathChanged) {
      // So is the list an item stands beside or over: Back would take it to where it was when the
      // item was opened.
      if (isTraversed && isSameList(fromLocation.href, toLocation.href))
        window.scrollTo({ top: listScrolled });
      return;
    }

    // The router has scrolled by now, and the old screen has to fade where it stood.
    const { style } = document.documentElement;
    style.setProperty('--scrolled', `${window.scrollY - scrolled}px`);

    // Back goes on from the link that was followed, or the next Tab would throw the page to its top.
    if (isFirst) return;
    const main = document.querySelector('main');
    if (!main) return;
    if (isTabChange(fromLocation.pathname, toLocation.pathname))
      return main.querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    const isBack = toLocation.state.__TSR_index < fromLocation.state.__TSR_index;
    const links = isBack ? [...main.querySelectorAll('a')] : [];
    const followed =
      links.find((link) => link.getAttribute('href') === fromLocation.href) ??
      links.find((link) => link.pathname === fromLocation.pathname);
    // A screen of one field gives it focus itself.
    const own = main.querySelector<HTMLElement>('[data-takes-focus]');
    const target = followed ?? own ?? main.querySelector('h1');
    if (target) target.focus({ preventScroll: true });
    else forTitle.observe(main, { childList: true, subtree: true });
  });

  return { queryClient, router };
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createApp>['router'];
  }
}

export const App = ({ queryClient, router }: ReturnType<typeof createApp>) => (
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>
);
