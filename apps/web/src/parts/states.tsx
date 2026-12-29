import { CircleAlert, CloudOff, CloudUpload } from 'lucide-react';
import { type ComponentProps, type ReactNode, useEffect, useState } from 'react';
import type { Dict } from '../i18n/messages';
import { useT } from '../i18n/use-t';
import { Icon } from './icon';
import { Link, LinkButton } from './link';
import { refusalOf } from './refusals';
import { Rows } from './rows';

/** One line at the top of the list: it is about the app, so it is said once [Shared parts]. */
export function Offline({ offline }: { offline: boolean }) {
  const t = useT();
  // The region is there before its words, or a screen reader may miss them.
  return (
    <div role="status">
      {offline && (
        <p className="fade-part flex items-center gap-12 rounded-[12px] bg-panel p-16 text-small">
          <Icon of={CloudOff} size={18} />
          <span>
            <span className="font-strong">{t.offline.lead}</span> {t.offline.rest}
          </span>
        </p>
      )}
    </div>
  );
}

/** On the item whose change has not been sent yet. */
export function Waiting() {
  const t = useT();
  return (
    <p role="status" className="flex items-center gap-8 text-small text-muted">
      <Icon of={CloudUpload} size={16} />
      {t.offline.waiting}
    </p>
  );
}

/** On the item it is about: what was undone, why, and what to do. Never on panel [Foundations]. */
export function ChangeError({
  change,
  error,
  onStep,
}: {
  change: keyof Dict['refusal']['undone'];
  /** The key core or the API answered with. */
  error: string;
  onStep: () => void;
}) {
  const { refusal } = useT();
  const { why, step, unsaved, alone } = refusalOf(error);
  const undone = unsaved ? refusal.unsaved : refusal.undone[change];
  return (
    <ErrorLine
      lead={alone ? refusal.why[why] : undone}
      rest={!alone && refusal.why[why]}
      step={refusal.step[step]}
      onStep={onStep}
    />
  );
}

/** *Foundations*' failed action: the first sentence in error, the rest in ink, the link under it. */
export const ErrorLine = ({
  lead,
  rest,
  step,
  onStep,
  to,
}: {
  lead: string;
  rest?: string | false;
  step?: string;
  onStep?: () => void;
  /** Where the step leads, when it is another screen. */
  to?: Pick<ComponentProps<'a'>, 'href' | 'onClick'>;
}) => (
  <div role="alert" className="flex items-start gap-8 text-small">
    <span className="flex h-(--text-small--line-height) items-center text-error">
      <Icon of={CircleAlert} size={16} />
    </span>
    <div>
      <p>
        <span className="font-strong text-error">{lead}</span>
        {rest && <> {rest}</>}
      </p>
      {step && (
        <p className="mt-12">
          {to ? <Link {...to}>{step}</Link> : <LinkButton onClick={onStep}>{step}</LinkButton>}
        </p>
      )}
    </div>
  </div>
);

/** A message with no item to stand on; one about the whole home has no name. */
export const MessageCard = ({ name, children }: { name?: string; children: ReactNode }) => (
  <div className="flex flex-col gap-8 rounded-card border border-hairline bg-card p-16">
    {name && <p className="text-row wrap-anywhere">{name}</p>}
    {children}
  </div>
);

/** In place of a place or an item another person deleted, or that never was. */
export function Gone({
  what,
  ...to
}: { what: 'place' | 'item' } & Pick<ComponentProps<'a'>, 'href' | 'onClick'>) {
  const { gone } = useT();
  return (
    <MessageCard>
      <ErrorLine {...gone[what]} to={to} />
    </MessageCard>
  );
}

/** In place of what did not load, or above what an earlier read brought [Navigation and Home]. */
export function NotLoaded({
  error,
  older,
  bare = false,
  onStep,
}: {
  /** The key the read was answered with. */
  error: string;
  /** What was read before still stands under it. */
  older: boolean;
  /** On a card already. */
  bare?: boolean;
  onStep: () => void;
}) {
  const { refusal, notLoaded, notUpdated } = useT();
  const { why, step, unsaved } = refusalOf(error);
  const line = (
    <ErrorLine
      lead={unsaved ? (older ? notUpdated : notLoaded) : refusal.why[why]}
      rest={unsaved && refusal.why[why]}
      step={refusal.step[step]}
      onStep={onStep}
    />
  );
  return bare ? line : <MessageCard>{line}</MessageCard>;
}

/** Nothing under a second, or a quick answer flashes shapes that go at once. */
const QUIET = 1000;
/** Whether what is loading has taken long enough to say so. */
export function useLate() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), QUIET);
    return () => clearTimeout(timer);
  }, []);
  return late;
}

const NAMES = ['w-[62%]', 'w-[48%]', 'w-[70%]'];
const PLACES = ['w-[44%]', 'w-[52%]', 'w-[38%]'];

/** The rows of a list before the first ones arrive. */
export const RowShapes = () => (
  <Rows>
    {NAMES.map((name, i) => (
      <li key={name} className="p-16">
        <div className="breathe">
          <Shapes line="row" height="h-16" left={name} right="w-[12%]" />
          <div className="mt-4">
            <Shapes line="small" height="h-12" left={PLACES[i]!} right="w-[22%]" />
          </div>
          <div className="mt-12 h-[6px] rounded-wear-bar bg-hairline" />
          <div className="mt-8">
            <Shapes line="small" height="h-12" left="w-[29%]" right="w-[38%]" />
          </div>
        </div>
      </li>
    ))}
  </Rows>
);

/** The same for the replacements of the History tab. */
export const HistoryShapes = () => (
  <Rows>
    {NAMES.map((name, i) => (
      <li key={name} className="p-16">
        <div className="breathe">
          <Shapes line="row" height="h-16" left={name} right="w-[22%]" />
          <div className="mt-4">
            <Shapes line="small" height="h-12" left={PLACES[i]!} right="w-[16%]" />
          </div>
        </div>
      </li>
    ))}
  </Rows>
);

/** A first visit alone: a list that is being refreshed keeps its rows. `children` are the shapes of
 *  what is no list of items. */
export function Loading({ children }: { children?: ReactNode }) {
  const t = useT();
  const late = useLate();

  return (
    <>
      {/* Beside the busy list, not in it: what changes in a busy region may go unsaid. */}
      <p role="status" className="sr-only">
        {late && t.loading}
      </p>
      <div aria-busy="true">
        {late && (
          <div aria-hidden className="fade-part">
            {children ?? <RowShapes />}
          </div>
        )}
      </div>
    </>
  );
}

const LINES = {
  row: 'h-(--text-row--line-height)',
  small: 'h-(--text-small--line-height)',
};

/** Two bars on a line as tall as the text that will stand there, so the rows do not jump. */
const Shapes = ({
  line,
  height,
  left,
  right,
}: {
  line: keyof typeof LINES;
  height: string;
  left: string;
  right: string;
}) => (
  <div className={`flex items-center justify-between ${LINES[line]}`}>
    {[left, right].map((width, i) => (
      <div key={i} className={`rounded-[4px] bg-hairline ${height} ${width}`} />
    ))}
  </div>
);

/** A head, a sentence and one action: nothing yet, nothing found, nothing due. Under a screen's title
 *  that says it all, it has no head. */
export const Empty = ({
  title,
  text,
  children,
}: {
  title?: string;
  text?: ReactNode;
  children?: ReactNode;
}) => (
  <div className="rounded-card border border-hairline bg-card p-20">
    {title && <h2 className="mb-4 text-head wrap-anywhere">{title}</h2>}
    {text && <p className="max-w-[80ch] text-body wrap-anywhere text-muted">{text}</p>}
    {children && <div className="mt-16">{children}</div>}
  </div>
);
