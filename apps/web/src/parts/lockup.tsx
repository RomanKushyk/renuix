import { lockup } from '@renuix/theme';
import { useT } from '../i18n/use-t';

/** The plate with the mark, and the wordmark beside it. It does not grow with the text [Brand]. */
export function Lockup({ size }: { size: keyof typeof lockup }) {
  const { plate, corner, gap, wordmark } = lockup[size];
  return (
    <p className="flex items-center font-strong tracking-[-0.01em]" style={{ gap }}>
      <svg
        viewBox="0 0 120 120"
        aria-hidden
        className="shrink-0 bg-accent fill-on-accent"
        style={{ width: plate, height: plate, borderRadius: corner }}
      >
        <path d="M39 26 H46 A7 7 0 0 1 53 33 V87 A7 7 0 0 1 46 94 H39 A7 7 0 0 1 32 87 V33 A7 7 0 0 1 39 26 Z" />
        <path d="M67 26 H83 A6 6 0 0 1 89 32 V34 A22 22 0 0 1 67 56 H66 A5 5 0 0 1 61 51 V32 A6 6 0 0 1 67 26 Z" />
      </svg>
      <span className="leading-none" style={{ fontSize: wordmark }}>
        {useT().name.toLowerCase()}
      </span>
    </p>
  );
}
