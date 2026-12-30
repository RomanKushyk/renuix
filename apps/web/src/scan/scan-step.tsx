import { Info } from 'lucide-react';
import { type ReactNode, useEffect, useEffectEvent, useRef } from 'react';
import { useT } from '../i18n/use-t';
import { Button } from '../parts/button';
import { Icon } from '../parts/icon';
import { Sheet, type SheetProps } from '../parts/sheet';
import { ErrorLine } from '../parts/states';
import type { Box } from './box';
import { type At, type Fail, useCamera } from './use-camera';

/** How long a code that was read is shown before the form is back. */
const SHOWN = 600;

/** The camera, in the place of the form it fills [Forms and organising, Reading a barcode with the
 *  camera]. Opened once more, it is another `key`. */
export function ScanStep({
  open,
  onRead,
  onClose,
  onType,
  returnTo,
}: {
  open: boolean;
  /** At once, so that it is in the form however the step is left. */
  onRead: (code: string) => void;
  onClose: () => void;
  onType: () => void;
  returnTo: SheetProps['returnTo'];
}) {
  const t = useT();
  return (
    <Sheet
      holds="form"
      open={open}
      title={t.scan.title}
      onClose={onClose}
      returnTo={returnTo}
      foot={
        <div className="flex flex-col">
          <Button variant="secondary" label={t.scan.type} onClick={onType} />
        </div>
      }
    >
      <Camera isOn={open} onRead={onRead} onShown={onClose} />
    </Sheet>
  );
}

/** Inside the sheet, which draws it when it opens: the picture is there to be read from then on. */
function Camera({
  isOn,
  onRead,
  onShown,
}: {
  isOn: boolean;
  onRead: (code: string) => void;
  onShown: () => void;
}) {
  const t = useT();
  const { at, picture, show, read, again } = useCamera(isOn, onRead);
  const isShown = isOn && read !== undefined;
  const shown = useEffectEvent(onShown);
  useEffect(() => {
    if (!isShown) return;
    const timer = setTimeout(() => shown(), SHOWN);
    return () => clearTimeout(timer);
  }, [isShown]);

  const whole = useRef<HTMLDivElement>(null);
  return (
    <div ref={whole}>
      <ScanView
        at={at}
        read={read}
        onAgain={() => {
          // The button goes with its words, so the name takes the focus.
          whole.current?.closest('[role="dialog"]')?.querySelector('h2')?.focus();
          again();
        }}
      >
        {picture && (
          <video
            ref={show}
            autoPlay
            muted
            playsInline
            aria-label={t.scan.picture}
            className={`fade-part absolute inset-0 size-full object-cover ${picture.isMirrored ? '-scale-x-100' : ''}`}
          />
        )}
      </ScanView>
    </div>
  );
}

const isFail = (at: At): at is Fail =>
  at === 'refused' || at === 'none' || at === 'busy' || at === 'notLoaded';

/** The picture with its words, or what is said in its place. */
export function ScanView({
  at,
  read,
  onAgain,
  children,
}: {
  at: At;
  read?: { code: string; box: Box };
  onAgain: () => void;
  /** The picture; none until the camera is on. */
  children?: ReactNode;
}) {
  const t = useT();
  const words = at === 'quiet' || isFail(at) ? undefined : t.scan.says[at];
  const isNoted = at === 'nothing' || at === 'notProduct';
  return (
    <div className="@container mt-12">
      <div className="flex flex-col gap-12 side:flex-row side:gap-16">
        {children ? (
          <div className="relative mx-auto aspect-[4/3] w-[max(192px,min(100%,(100dvh-15rem)*4/3))] shrink-0 overflow-hidden rounded-[12px] bg-panel side:mx-0 side:w-[192px]">
            {children}
            <Corners round={read?.box} />
          </div>
        ) : (
          // As tall as the picture will be, so the sheet does not move.
          <div
            className={`grid min-h-[max(144px,calc(min(100cqw,(100dvh-15rem)*4/3)*3/4))] w-full shrink-0 place-items-center rounded-[12px] p-20 side:min-h-[144px] ${isFail(at) ? 'border border-hairline bg-card' : 'bg-panel'}`}
          >
            {isFail(at) ? (
              <div className="fade-part">
                <ErrorLine
                  {...t.scan.fails[at]}
                  step={at === 'none' ? undefined : t.refusal.step.tryAgain}
                  onStep={onAgain}
                />
              </div>
            ) : (
              words && (
                <p aria-hidden className="fade-part text-center">
                  {words}
                </p>
              )
            )}
          </div>
        )}
        <div
          className={`min-h-(--text-body--line-height) ${children ? 'side:min-w-0 side:grow' : 'side:absolute'}`}
        >
          {read && <p className="fade-part font-data text-row">{read.code}</p>}
          {/* There before its words are, or they would not be said. */}
          <div role="status">
            {!read && words && (
              <p
                key={at}
                className={children ? (isNoted ? 'fade-part flex gap-8' : undefined) : 'sr-only'}
              >
                {isNoted && (
                  <span className="flex h-(--text-body--line-height) items-center">
                    <Icon of={Info} size={16} />
                  </span>
                )}
                <span>{words}</span>
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Where a pack is held. */
const AIM: Box = { left: 8, top: 19, width: 84, height: 62 };
const TURNS = [
  'top-0 left-0',
  'top-0 right-0 rotate-90',
  'right-0 bottom-0 rotate-180',
  'bottom-0 left-0 -rotate-90',
];
const CORNER = 'M0 26V10Q0 0 10 0H26';

/** Over the middle of the picture, and round the code once it is read. */
const Corners = ({ round = AIM }: { round?: Box }) => (
  <div
    aria-hidden
    className="absolute transition-[left,top,width,height] duration-part-in ease-enter motion-reduce:transition-none"
    style={{
      left: `${round.left}%`,
      top: `${round.top}%`,
      width: `${round.width}%`,
      height: `${round.height}%`,
    }}
  >
    {TURNS.map((turn) => (
      <svg
        key={turn}
        viewBox="0 0 28 28"
        fill="none"
        strokeLinecap="round"
        className={`absolute size-[28px] overflow-visible ${turn}`}
      >
        <path d={CORNER} className="corner-edge" />
        <path d={CORNER} className="corner-line" />
      </svg>
    ))}
  </div>
);
