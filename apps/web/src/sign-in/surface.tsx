import type { ReactNode } from 'react';
import { LANGUAGES } from '../i18n/messages';
import { useLanguage } from '../i18n/use-t';
import { Lockup } from '../parts/lockup';
import { language } from '../preferences';

/** What stands outside the shell: the page itself on a phone, a card from 768 [Sign-in and settings]. */
export const Surface = ({ children }: { children: ReactNode }) => (
  <div
    data-outside
    className="flex min-h-dvh flex-col px-[max(16px,env(safe-area-inset-left),env(safe-area-inset-right))] pt-16 pb-[max(4px,env(safe-area-inset-bottom))]"
  >
    {/* Over the languages, or they would show through a list that hangs out of the card. */}
    <div className="card-part mb-24 w-full wide:z-10 wide:m-auto wide:w-[400px] wide:rounded-card wide:border wide:border-hairline wide:bg-card wide:p-32">
      <div className="lockup-part w-fit">
        <Lockup size="header" />
      </div>
      <main className="screen-part mt-48 wide:mt-32">{children}</main>
    </div>
    <Languages />
  </div>
);

/** The person's own setting, the one in settings [Language]. */
function Languages() {
  const used = useLanguage();
  return (
    <div className="mt-auto flex flex-wrap justify-center gap-x-20 text-small wide:mt-0">
      {LANGUAGES.map(({ code, name }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={code === used}
          onClick={() => language.choose(code)}
          className={`target min-h-[44px] rounded-[5px] outline-accent press-motion focus-visible:outline-2 ${code === used ? 'font-strong text-ink' : 'text-muted hover:text-ink'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
