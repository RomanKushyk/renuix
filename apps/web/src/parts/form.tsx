import { zodResolver } from '@hookform/resolvers/zod';
import { Trash2 } from 'lucide-react';
import {
  type ComponentProps,
  type ReactNode,
  type Ref,
  createContext,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  type DefaultValues,
  type FieldValues,
  type Path,
  type UseFormReturn,
  get,
  useForm,
  useFormState,
} from 'react-hook-form';
import type * as z from 'zod';
import { useT } from '../i18n/use-t';
import { wordsOf } from '../typed';
import { Button } from './button';
import { MoreIsOpen } from './more';
import { Sheet } from './sheet';
import { ChangeError } from './states';

/** What holds a form over the page: src/shell/forms.tsx. */
export const FormPlace = createContext<{
  open: boolean;
  /** Saved, deleted or closed with nothing changed; or closed with something typed, and its name. */
  onLeave: (typed?: { name: string }) => void;
  /** Given a way to close it from outside, as its close button does. */
  close?: Ref<() => void>;
  /** What takes the focus of a form that is back after a step in its place. */
  startOn?: () => HTMLElement | null;
}>({ open: false, onLeave: () => {} });

/** A change refused at once, for no field of the form. */
export type Refused = Pick<ComponentProps<typeof ChangeError>, 'change' | 'error'>;
/** What came of a press: false or a refusal keeps the form open. A delete that asks first is false. */
type Taken = boolean | void | Refused;

/** Checked on Save, then again as each field is corrected [Shared parts, Field]. */
export const useTypedForm = <In extends FieldValues, Out>(
  schema: z.ZodType<Out, In>,
  start: DefaultValues<In>,
) =>
  useForm<In, unknown, Out>({
    resolver: zodResolver(schema),
    defaultValues: start,
    // It goes by the order the fields were made in, and cannot reach one that is folded away.
    shouldFocusError: false,
  });

/** What each field has to say of what was typed in it. */
export function useMistakes<In extends FieldValues, Out>({
  control,
}: UseFormReturn<In, unknown, Out>) {
  const t = useT();
  const { errors } = useFormState({ control });
  return (field: Path<In>): string | undefined => {
    const found: { message?: string } | undefined = get(errors, field);
    return found?.message === undefined ? undefined : wordsOf(t, found.message);
  };
}

/** A form in its sheet, with its buttons pinned. Closed with something typed, it says so to what holds
 *  it, which can give it back [Forms and organising, Closing with typed text]. */
export function FormSheet<In extends FieldValues, Out>({
  form,
  title,
  name,
  save,
  onSave,
  onDelete,
  onAgain,
  children,
  ...sheet
}: {
  form: UseFormReturn<In, unknown, Out>;
  title: string;
  /** The name typed so far. */
  name: string;
  /** What the filled button says. */
  save: string;
  /** False when it was refused for a field, which was told so; a refusal of the whole is said over the
   *  fields. */
  onSave: (values: Out) => Taken;
  onDelete?: () => Taken;
  /** What comes before a refused press is made again. */
  onAgain?: () => void;
  children: ReactNode;
} & Pick<ComponentProps<typeof Sheet>, 'above' | 'returnTo'>) {
  const t = useT();
  const id = useId();
  const { open, onLeave, close: closeRef, startOn } = useContext(FormPlace);
  const { isDirty, submitCount } = useFormState({ control: form.control });
  const more = useState(false);
  const fields = useRef<HTMLFormElement>(null);

  // After the mistakes are drawn, and what holds one has unfolded.
  useEffect(() => {
    if (submitCount > 0)
      fields.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [submitCount]);

  // Its words come in over the fields, which may be scrolled away, so they take the focus.
  const [refused, setRefused] = useState<Refused & { press: () => void }>();
  const said = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (refused) said.current?.focus();
  }, [refused]);
  const settle = (taken: Taken, press: () => void) => {
    setRefused(typeof taken === 'object' ? { ...taken, press } : undefined);
    if (taken === undefined || taken === true) onLeave();
  };
  // The question took the form's place: kept, the form is back where it was left.
  const eraser = useRef<HTMLButtonElement>(null);
  const hasAsked = useRef(false);
  const erase = () => {
    const taken = onDelete!();
    hasAsked.current = taken === false;
    settle(taken, erase);
  };

  const close = () => {
    hasAsked.current = false;
    onLeave(isDirty ? { name: name.trim() || title } : undefined);
  };
  useImperativeHandle(closeRef, () => close);

  return (
    <Sheet
      {...sheet}
      holds="form"
      open={open}
      title={title}
      onClose={close}
      startOn={() => startOn?.() ?? (hasAsked.current ? eraser.current : null)}
      foot={
        // Delete has no edge of its own, so there is less room under it.
        <div className={`flex flex-col gap-4 ${onDelete ? '-mb-8' : ''}`}>
          <Button type="submit" form={id} label={save} />
          {onDelete && (
            <Button ref={eraser} variant="plain" icon={Trash2} label={t.delete} onClick={erase} />
          )}
        </div>
      }
    >
      <MoreIsOpen value={more}>
        <form
          ref={fields}
          id={id}
          noValidate
          className="mt-12 flex flex-col gap-16"
          onSubmit={(event) => {
            void form.handleSubmit((values) => {
              // Made again, it saves what is typed by then.
              settle(onSave(values), () => fields.current?.requestSubmit());
            })(event);
          }}
        >
          {refused && (
            <div
              ref={said}
              tabIndex={-1}
              className="fade-part rounded-[5px] outline-offset-4 outline-accent focus-visible:outline-2"
            >
              <ChangeError
                change={refused.change}
                error={refused.error}
                onStep={() => {
                  onAgain?.();
                  refused.press();
                }}
              />
            </div>
          )}
          {children}
        </form>
      </MoreIsOpen>
    </Sheet>
  );
}
