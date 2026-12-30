import { layout } from '@renuix/theme';
import { Outlet, createLink, useLinkProps, useMatches } from '@tanstack/react-router';
import { Download, House, type LucideIcon, SunMoon, UserRound } from 'lucide-react';
import { useState } from 'react';
import { Astray } from '../home/not-read';
import { useMyHome } from '../home/use-home';
import { LANGUAGES } from '../i18n/messages';
import { useLanguage, useT } from '../i18n/use-t';
import { NavRow } from '../parts/nav-row';
import { Rows } from '../parts/rows';
import { NotLoaded } from '../parts/states';
import { useWindowFrom } from '../parts/window';
import { theme, useChosen } from '../preferences';
import { WayUp } from '../rooms/path-to';
import { useSignInAgain } from '../session';
import { Screen } from '../shell/screen';
import { HomePage } from './home-page';

const PAGES = [
  { to: '/home/settings/home', of: 'home', icon: House },
  { to: '/home/settings/appearance', of: 'appearance', icon: SunMoon },
  { to: '/home/settings/account', of: 'account', icon: UserRound },
  { to: '/home/settings/data', of: 'data', icon: Download },
] as const satisfies readonly { to: string; of: string; icon: LucideIcon }[];
type Page = (typeof PAGES)[number];

/** A list and its pages on a phone; from 768 tabs over the open one [Sign-in and settings]. */
export function Settings() {
  const t = useT();
  const words = t.settings;
  const home = useMyHome();
  const isWide = useWindowFrom(layout.wideFrom);
  // What is drawn, not where the page is going.
  const pathname = useMatches({ select: (matches) => matches.at(-1)!.pathname });
  const open = PAGES.find(({ to }) => to === pathname) ?? (isWide ? PAGES[0] : undefined);
  // The page that was opened first comes in with its screen, and fades only when it is back.
  const [shown, setShown] = useState({ open, isChanged: false });
  if (shown.open !== open) setShown({ open, isChanged: true });

  const isUnderTabs = isWide && open;
  return (
    <Screen
      name={open && !isWide ? words[open.of] : words.name}
      within={open && `${words[open.of]} · ${words.name}`}
      above={
        open ? (
          <WayUp to="/home/settings">{words.name}</WayUp>
        ) : (
          <WayUp to="/home">{t.nav.home}</WayUp>
        )
      }
    >
      {isUnderTabs && <Tabs open={open} />}
      <div
        key={open?.of}
        className={`max-w-[40rem] ${isUnderTabs && shown.isChanged ? 'fade-part' : ''}`}
      >
        {home.reads.nodes.known && <Astray home={home} />}
        <Outlet />
      </div>
    </Screen>
  );
}

function Tabs({ open }: { open: Page }) {
  const t = useT();
  return (
    <nav aria-label={t.settings.name} className="mb-20 border-b border-hairline">
      <ul className="flex flex-wrap gap-x-24">
        {PAGES.map((page) => (
          <Tab key={page.of} page={page} isOpen={page === open} />
        ))}
      </ul>
    </nav>
  );
}

function Tab({ page: { to, of }, isOpen }: { page: Page; isOpen: boolean }) {
  const t = useT();
  const link = useLinkProps({ to });
  return (
    <li>
      <a
        {...link}
        aria-current={isOpen ? 'page' : undefined}
        className={`relative flex min-h-[44px] items-center rounded-[5px] text-body outline-accent after:absolute after:inset-x-0 after:-bottom-px after:h-[2px] after:bg-accent after:transition-opacity after:duration-part-in after:ease-fade focus-visible:outline-2 ${isOpen ? 'font-strong text-ink' : 'text-muted after:opacity-0 hover:text-ink'}`}
      >
        {t.settings[of]}
      </a>
    </li>
  );
}

const RowLink = createLink(NavRow);

/** The address of settings alone: the list, or from 768 the first page. */
export function SettingsStart() {
  const isWide = useWindowFrom(layout.wideFrom);
  return isWide ? <HomePage /> : <List />;
}

function List() {
  const t = useT();
  const words = t.settings;
  const language = useLanguage();
  const { state } = useMyHome();
  const look = words.themes[useChosen(theme) ?? 'system'].toLocaleLowerCase(language);
  const values: Partial<Record<Page['of'], string>> = {
    home: state.home?.value.name,
    appearance: `${LANGUAGES.find(({ code }) => code === language)!.name}, ${look}`,
  };
  return (
    <>
      <div className="not-empty:mb-12">
        <Ended />
      </div>
      <Rows>
        {PAGES.map(({ to, of, icon }) => (
          <RowLink key={of} to={to} icon={icon} label={words[of]} value={values[of]} />
        ))}
      </Rows>
    </>
  );
}

/** A session that ended, said where the home was read. */
export function Ended() {
  const { homes } = useMyHome().reads;
  const signInAgain = useSignInAgain();
  return (
    homes.error === 'auth.sessionExpired' && (
      <NotLoaded error={homes.error} older={homes.known} onStep={signInAgain} />
    )
  );
}
