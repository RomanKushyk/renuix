import { ScanLine } from 'lucide-react';
import {
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react';
import { type UseFormReturn, useFormState } from 'react-hook-form';
import { useT } from '../i18n/use-t';
import { IconButton } from '../parts/button';
import { Field } from '../parts/field';
import { FormPlace, useMistakes } from '../parts/form';
import { LinkButton } from '../parts/link';
import type { SheetProps } from '../parts/sheet';
import type { Saved, Texts } from '../rooms/node-values';
import { typedEan } from '../typed';
import { ScanStep } from './scan-step';

type Form = UseFormReturn<Texts, unknown, Saved>;
interface News {
  text: string;
  /** How long it waits. */
  after: number;
}

/** What the form keeps of its scans while it gives its place to the camera. */
const Scans = createContext<{
  scan: () => void;
  /** What the field had before the last read, when it was another code. */
  was?: string;
  undo: () => void;
  /** The field was changed by hand. */
  onTyped: () => void;
  isMarked: boolean;
  onMarked: () => void;
  news?: News;
  onSaid: () => void;
  field?: RefObject<HTMLDivElement | null>;
}>({
  scan: () => {},
  undo: () => {},
  onTyped: () => {},
  isMarked: false,
  onMarked: () => {},
  onSaid: () => {},
});

/** A long number would be read out as one, in millions. */
const spelt = (code: string) => [...code].join(' ');
/** A region filled as its sheet opens goes unsaid, and so does what the focus speaks over. */
const SETTLED = 500;

/** Holds a form with a barcode, and puts the camera in its place [Forms and organising, Reading a
 *  barcode with the camera]. */
export function WithScan({
  form,
  returnTo,
  children,
}: {
  form: Form;
  /** What takes the focus when the form is left from the camera. */
  returnTo: NonNullable<SheetProps['returnTo']>;
  children: ReactNode;
}) {
  const t = useT();
  const place = useContext(FormPlace);
  const { isSubmitted } = useFormState({ control: form.control });
  const [isOn, setIsOn] = useState(false);
  const [turn, setTurn] = useState(0);
  const [was, setWas] = useState<string>();
  const [isMarked, setIsMarked] = useState(false);
  const [news, setNews] = useState<News>();
  // Left from the camera and given back, it is the form.
  if (isOn && !place.open) setIsOn(false);

  const field = useRef<HTMLDivElement>(null);
  const backOn = useRef<'button' | 'input'>(undefined);
  const leave = (to: 'button' | 'input') => {
    backOn.current = to;
    setIsOn(false);
  };
  const startOn = () => {
    const target = backOn.current && field.current?.querySelector<HTMLElement>(backOn.current);
    backOn.current = undefined;
    if (!target) return null;
    field.current?.scrollIntoView({ block: 'center' });
    return target;
  };

  const put = (code: string) =>
    form.setValue('ean', code, { shouldDirty: true, shouldValidate: isSubmitted });
  function take(code: string) {
    const old = form.getValues('ean');
    const isSame = typedEan.safeParse(old).data === code;
    const other = isSame ? undefined : old.trim() || undefined;
    if (!isSame) {
      put(code);
      setWas(other);
    }
    const said = [t.scan.read(spelt(code)), other && t.scan.was(spelt(other))];
    setNews({ text: said.filter(Boolean).join(' '), after: SETTLED });
    setIsMarked(true);
  }
  function undo() {
    if (was === undefined) return;
    put(was);
    setWas(undefined);
    setIsMarked(false);
    setNews({ text: t.scan.back(spelt(was)), after: 0 });
    // The link goes with its line.
    field.current?.querySelector('button')?.focus();
  }

  return (
    <>
      <FormPlace value={{ ...place, open: place.open && !isOn, startOn }}>
        <Scans
          value={{
            scan: () => {
              // Of the last read, and the form may have gone before they were over.
              setIsMarked(false);
              setNews(undefined);
              setTurn((last) => last + 1);
              setIsOn(true);
            },
            was,
            undo,
            onTyped: () => setWas(undefined),
            isMarked,
            onMarked: () => setIsMarked(false),
            news,
            onSaid: () => setNews(undefined),
            field,
          }}
        >
          {children}
        </Scans>
      </FormPlace>
      {turn > 0 && (
        <ScanStep
          key={turn}
          open={place.open && isOn}
          onRead={take}
          onClose={() => leave('button')}
          onType={() => leave('input')}
          // Closed before the form has left, the form is not drawn anew and takes no focus itself.
          returnTo={(opener) => startOn() ?? returnTo(opener)}
        />
      )}
    </>
  );
}

/** The barcode, typed or read with the camera. */
export function BarcodeField({ form }: { form: Form }) {
  const t = useT();
  const mistake = useMistakes(form);
  const { scan, was, undo, onTyped, isMarked, onMarked, news, onSaid, field } = useContext(Scans);
  return (
    <div
      ref={field}
      className={`flex flex-col gap-8 ${isMarked ? 'mark-field' : ''}`}
      onAnimationEnd={({ target }) => target instanceof HTMLInputElement && onMarked()}
    >
      <Field
        label={t.item.barcode}
        inputMode="numeric"
        autoComplete="off"
        {...form.register('ean', { onChange: onTyped })}
        error={mistake('ean')}
        inside={<IconButton icon={ScanLine} label={t.scan.title} onClick={scan} />}
      />
      {was !== undefined && (
        <p className="flex flex-wrap items-center gap-x-12 text-small text-muted">
          <span className="min-w-0 wrap-anywhere">{t.scan.was(was)}</span>
          <LinkButton onClick={undo}>{t.undo.action}</LinkButton>
        </p>
      )}
      <Said news={news} onSaid={onSaid} />
    </div>
  );
}

/** Says each thing once: drawn anew with the form, it has nothing left to say. */
function Said({ news, onSaid }: { news?: News; onSaid: () => void }) {
  const [text, setText] = useState('');
  const done = useEffectEvent(onSaid);
  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => {
      setText(news.text);
      done();
    }, news.after);
    return () => clearTimeout(timer);
  }, [news]);
  return (
    <p role="status" className="sr-only">
      {text}
    </p>
  );
}
