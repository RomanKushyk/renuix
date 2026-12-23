// "The button font is Google Sans Medium" (Google, Branding guidelines). Only this button takes it, in
// the two scripts its label has.
import '@fontsource/google-sans/cyrillic-500.css';
import '@fontsource/google-sans/latin-500.css';
import { LoaderCircle } from 'lucide-react';
import { useT } from '../i18n/use-t';
import { CONTROL, native, type Native } from '../parts/button';
import { Icon } from '../parts/icon';
import googleG from './google-g.svg';

/** Google's own button: its colours stand in index.css, the one place that is not a state [Brand]. */
export function GoogleButton(props: Native & { busy: boolean }) {
  return (
    <button
      {...native(props)}
      className={`${CONTROL} google-button min-h-48 w-full gap-12 rounded-[12px] border px-20 py-8`}
    >
      <span className="flex size-20 shrink-0 items-center justify-center">
        {props.busy ? (
          <Icon of={LoaderCircle} size={18} className="spinner" />
        ) : (
          <img src={googleG} alt="" className="size-20" />
        )}
      </span>
      {useT().signIn.google}
    </button>
  );
}
