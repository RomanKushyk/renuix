import { zodResolver } from '@hookform/resolvers/zod';
import { Trash2 } from 'lucide-react';
import {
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

/** What holds a form over the page: src/shell/forms.tsx. */
export const FormPlace = createContext<{
  open: boolean;
  /** Saved, deleted or closed with nothing changed; or closed with something typed, and its name. */
  onLeave: (typed?: { name: string }) => void;
  /** Given a way to close it from outside, as its close button does. */
  close?: Ref<() => void>;
}>({ open: false, onLeave: () => {} });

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
  children,
}: {
  form: UseFormReturn<In, unknown, Out>;
  title: string;
  /** The name typed so far. */
  name: string;
  /** What the filled button says. */
  save: string;
  /** False when the change was refused at once: the form stays, with what the refusal set in it. */
  onSave: (values: Out) => boolean | void;
  onDelete?: () => boolean | void;
  children: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const { open, onLeave, close: closeRef } = useContext(FormPlace);
  const { isDirty, submitCount } = useFormState({ control: form.control });
  const more = useState(false);
  const fields = useRef<HTMLFormElement>(null);

  // After the mistakes are drawn, and what holds one has unfolded.
  useEffect(() => {
    if (submitCount > 0)
      fields.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [submitCount]);

  const close = () => onLeave(isDirty ? { name: name.trim() || title } : undefined);
  useImperativeHandle(closeRef, () => close);

  return (
    <Sheet
      holds="form"
      open={open}
      title={title}
      onClose={close}
      foot={
        // Delete has no edge of its own, so there is less room under it.
        <div className={`flex flex-col gap-4 ${onDelete ? '-mb-8' : ''}`}>
          <Button type="submit" form={id} label={save} />
          {onDelete && (
            <Button
              variant="plain"
              icon={Trash2}
              label={t.delete}
              onClick={() => {
                if (onDelete() !== false) onLeave();
              }}
            />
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
              if (onSave(values) !== false) onLeave();
            })(event);
          }}
        >
          {children}
        </form>
      </MoreIsOpen>
    </Sheet>
  );
}
