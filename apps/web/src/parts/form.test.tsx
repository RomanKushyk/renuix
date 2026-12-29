// @vitest-environment jsdom
import { fireEvent, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Controller, useWatch } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { optional, typedCount, typedFactor, typedName } from '../typed';
import { Field } from './field';
import { FormPlace, FormSheet, useMistakes, useTypedForm } from './form';
import { More } from './more';
import { type Place, PlaceField } from './place-field';

const PLACES: Place[] = [
  { id: 'kitchen', name: 'Kitchen', way: [] },
  { id: 'sink', name: 'Sink cupboard', way: ['Kitchen'] },
];

const schema = z.object({
  name: typedName,
  place: z.string().min(1, 'place'),
  factor: optional(typedFactor),
  spares: optional(typedCount),
});

interface Start {
  name: string;
  place: string;
  spares: string;
  factor: string;
}

/** What an item's form is made of: a text, a part with its own state, a number, and More. */
function ItemForm({
  start,
  onSave,
  onDelete,
  moreFirst,
}: {
  start?: Partial<Start>;
  /** False when it was refused at once, for its name. */
  onSave: (values: unknown) => boolean | void;
  onDelete?: () => boolean | void;
  /** More over Spares, so that the page's order is not the order the fields were made in. */
  moreFirst?: boolean;
}) {
  const form = useTypedForm(schema, {
    name: '',
    place: 'kitchen',
    spares: '',
    factor: '',
    ...start,
  });
  const mistake = useMistakes(form);
  const name = useWatch({ control: form.control, name: 'name' });
  const spares = (
    <Field
      label="Spares"
      inputMode="numeric"
      {...form.register('spares')}
      error={mistake('spares')}
    />
  );
  const more = (
    <More hasMistake={mistake('factor') !== undefined}>
      <Field
        label="Factor"
        inputMode="decimal"
        {...form.register('factor')}
        error={mistake('factor')}
      />
    </More>
  );
  return (
    <FormSheet
      form={form}
      title="Add an item"
      name={name}
      save="Save"
      onSave={(values) => {
        const taken = onSave(values);
        if (taken === false) form.setError('name', { message: 'op.unstorableText' });
        return taken;
      }}
      onDelete={onDelete}
    >
      <Field label="Name" {...form.register('name')} error={mistake('name')} />
      <Controller
        control={form.control}
        name="place"
        render={({ field }) => (
          <PlaceField
            label="Where"
            value={field.value}
            onChange={field.onChange}
            places={PLACES}
            error={mistake('place')}
          />
        )}
      />
      {moreFirst ? (
        <>
          {more}
          {spares}
        </>
      ) : (
        <>
          {spares}
          {more}
        </>
      )}
    </FormSheet>
  );
}

function Page({
  onLeave,
  ...form
}: { onLeave: (typed?: { name: string }) => void } & Parameters<typeof ItemForm>[0]) {
  return (
    <FormPlace value={{ open: true, onLeave }}>
      <ItemForm {...form} />
    </FormPlace>
  );
}

const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const where = () => screen.getByRole('button', { name: /^Where/ });
const save = () => screen.getByRole('button', { name: 'Save' });
const more = () => screen.getByRole('button', { name: 'More' });
const isWrong = (name: string) => field(name).getAttribute('aria-invalid') === 'true';
const press = () => userEvent.setup({ pointerEventsCheck: 0 });
const MISTAKE = {
  name: 'Enter a name.',
  spares: 'Enter a whole number, 0 or more.',
  factor: 'Enter a number from 0.1 to 10, such as 0.8.',
  place: 'Choose where it is.',
};

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  // Sheet asks about 768 and 1200: neither is met.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a form with mistakes', () => {
  it('keeps what was typed, names each mistake under its field, and puts focus on the first', async () => {
    const user = press();
    const [onSave, onLeave] = [vi.fn(), vi.fn()];
    render(<Page start={{ place: '' }} onSave={onSave} onLeave={onLeave} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.type(field('Spares'), 'x');
    await user.click(save());

    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
    expect(isWrong('Name')).toBe(true);
    expect(isWrong('Spares')).toBe(true);
    expect(screen.getByRole('textbox', { name: 'Name', description: MISTAKE.name })).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'Spares', description: MISTAKE.spares }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Where/, description: MISTAKE.place })).toBe(
      where(),
    );
    // What was typed is still there, and a field that was not wrong says nothing.
    expect(field('Spares').value).toBe('x');
    expect(onSave).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('puts focus on the first field that is wrong, not on the first field', async () => {
    const user = press();
    render(
      <Page
        start={{ name: 'Pitcher', place: '', spares: 'x' }}
        onSave={vi.fn()}
        onLeave={vi.fn()}
      />,
    );
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() => expect(document.activeElement).toBe(where()));
    expect(isWrong('Name')).toBe(false);
    expect(isWrong('Spares')).toBe(true);
  });

  it('says nothing while a field is typed in or left, only on Save', async () => {
    const user = press();
    render(<Page onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.type(field('Spares'), 'x');
    await user.tab();
    await user.click(field('Name'));
    await user.tab();
    expect(screen.queryByText(MISTAKE.spares)).toBeNull();
    expect(screen.queryByText(MISTAKE.name)).toBeNull();
    expect(isWrong('Spares')).toBe(false);
  });

  it('takes a message away as its field is corrected, and tells of a new one as it is made', async () => {
    const user = press();
    render(<Page start={{ spares: 'x' }} onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() => expect(isWrong('Name')).toBe(true));
    expect(isWrong('Spares')).toBe(true);

    await user.type(field('Name'), 'P');
    await waitFor(() => expect(screen.queryByText(MISTAKE.name)).toBeNull());
    expect(isWrong('Name')).toBe(false);
    // The other field is not corrected yet.
    expect(
      screen.getByRole('textbox', { name: 'Spares', description: MISTAKE.spares }),
    ).toBeTruthy();
    expect(field('Name').value).toBe('P');

    await user.clear(field('Spares'));
    await user.type(field('Spares'), '3');
    await waitFor(() => expect(screen.queryByText(MISTAKE.spares)).toBeNull());

    await user.clear(field('Name'));
    await waitFor(() => expect(isWrong('Name')).toBe(true));
    expect(screen.getByRole('textbox', { name: 'Name', description: MISTAKE.name })).toBeTruthy();
  });

  it('says its mistakes in Ukrainian, and More in its own words', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['uk']);
    const user = press();
    render(<Page onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() =>
      expect(
        screen.getByRole('textbox', { name: 'Name', description: 'Вкажіть назву.' }),
      ).toBeTruthy(),
    );
    expect(screen.getByRole('button', { name: 'Більше' })).toBeTruthy();
  });
});

describe('a form saved', () => {
  it('gives its values as read, and then leaves', async () => {
    const user = press();
    const [onSave, onLeave] = [vi.fn(), vi.fn()];
    render(<Page onSave={onSave} onLeave={onLeave} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.type(field('Name'), '  Pitcher cartridge  ');
    await user.type(field('Spares'), '3');
    await user.click(save());

    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      name: 'Pitcher cartridge',
      place: 'kitchen',
      spares: 3,
    });
    expect(onLeave.mock.calls[0]?.[0]).toBeUndefined();
    expect(onSave.mock.invocationCallOrder[0]!).toBeLessThan(onLeave.mock.invocationCallOrder[0]!);
  });

  it('reads a field left empty as no value at all', async () => {
    const user = press();
    const onSave = vi.fn();
    render(<Page onSave={onSave} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.type(field('Name'), 'Pitcher');
    await user.click(save());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const values = onSave.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(values.spares).toBeUndefined();
    expect(values.factor).toBeUndefined();
  });
});

describe('a form deleted', () => {
  it('has no Delete button unless it was given one to call', async () => {
    render(<Page onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('calls it and leaves, whatever else is wrong in the form', async () => {
    const user = press();
    const [onSave, onDelete, onLeave] = [vi.fn(), vi.fn(), vi.fn()];
    render(<Page start={{ spares: 'x' }} onSave={onSave} onDelete={onDelete} onLeave={onLeave} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(onLeave.mock.calls[0]?.[0]).toBeUndefined();
  });
});

describe('a form closed', () => {
  type User = ReturnType<typeof press>;
  const close = [
    [
      'by its Close button',
      (user: User) => user.click(screen.getByRole('button', { name: 'Close' })),
    ],
    ['by Escape', (user: User) => user.keyboard('{Escape}')],
  ] as const;

  describe.each(close)('%s', (_, leave) => {
    it('with nothing changed, leaves with nothing to offer back', async () => {
      const user = press();
      const onLeave = vi.fn();
      render(<Page onSave={vi.fn()} onLeave={onLeave} />);
      await screen.findByRole('dialog', { name: 'Add an item' });
      await leave(user);
      await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
      expect(onLeave.mock.calls[0]?.[0]).toBeUndefined();
    });

    it('with a name typed, leaves with it, and saves nothing', async () => {
      const user = press();
      const [onSave, onLeave] = [vi.fn(), vi.fn()];
      render(<Page onSave={onSave} onLeave={onLeave} />);
      await screen.findByRole('dialog', { name: 'Add an item' });
      await user.type(field('Name'), 'Pitcher cartridge');
      await leave(user);
      await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
      expect(onLeave).toHaveBeenCalledWith({ name: 'Pitcher cartridge' });
      expect(onSave).not.toHaveBeenCalled();
    });

    it.each([
      ['no name, but another field typed in', 'Spares', '4'],
      ['a name of spaces alone', 'Name', '   '],
    ])('with %s, leaves under the title of the form', async (__, typedIn, text) => {
      const user = press();
      const onLeave = vi.fn();
      render(<Page onSave={vi.fn()} onLeave={onLeave} />);
      await screen.findByRole('dialog', { name: 'Add an item' });
      await user.type(field(typedIn), text);
      await leave(user);
      await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
      expect(onLeave).toHaveBeenCalledWith({ name: 'Add an item' });
    });
  });
});

describe('a change that is refused at once', () => {
  it('leaves the form open as it is, with the refusal under its field and focus on it', async () => {
    const user = press();
    const onLeave = vi.fn();
    render(<Page onLeave={onLeave} onSave={() => false} />);
    await user.type(field('Name'), 'Filter');
    await user.click(save());

    await waitFor(() => expect(isWrong('Name')).toBe(true));
    expect(screen.getByText(/The text has a character/)).toBeTruthy();
    expect(field('Name').value).toBe('Filter');
    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('leaves it open when it was to be deleted', async () => {
    const onLeave = vi.fn();
    render(<Page onLeave={onLeave} onSave={() => {}} onDelete={() => false} />);
    await press().click(screen.getByRole('button', { name: 'Delete' }));
    expect(onLeave).not.toHaveBeenCalled();
  });
});

describe('More', () => {
  const folded = () => screen.queryByRole('textbox', { name: 'Factor' }) === null;

  it('is a button that folds the fields in and out, and keeps what was typed in them', async () => {
    const user = press();
    render(<Page onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    expect(more().getAttribute('aria-expanded')).toBe('false');
    expect(folded()).toBe(true);

    await user.click(more());
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(folded()).toBe(false);
    await user.type(field('Factor'), '0,7');

    await user.click(more());
    expect(more().getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(folded()).toBe(true));

    await user.click(more());
    expect(field('Factor').value).toBe('0,7');
  });

  it('opens on a failed Save when the only mistake is inside it, and focus goes to that field', async () => {
    const user = press();
    const [onSave, onLeave] = [vi.fn(), vi.fn()];
    render(<Page start={{ name: 'Pitcher', factor: 'abc' }} onSave={onSave} onLeave={onLeave} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    expect(folded()).toBe(true);
    await user.click(save());

    await waitFor(() => expect(document.activeElement).toBe(field('Factor')));
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(
      screen.getByRole('textbox', { name: 'Factor', description: MISTAKE.factor }),
    ).toBeTruthy();
    expect(field('Factor').value).toBe('abc');
    expect(onSave).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('brings the field that has focus into sight once it has unfolded', async () => {
    const user = press();
    const scrolled = vi.fn();
    render(<Page onLeave={() => {}} onSave={() => {}} start={{ name: 'Filter', factor: '11' }} />);
    await user.click(save());
    await waitFor(() => expect(document.activeElement).toBe(field('Factor')));
    field('Factor').scrollIntoView = scrolled;
    // jsdom has no animations, so React listens to the older name.
    fireEvent(
      document.querySelector('.unfold')!,
      new Event('webkitAnimationEnd', { bubbles: true }),
    );
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('opens too when a field outside it is wrong first, and focus stays with that field', async () => {
    const user = press();
    render(<Page start={{ factor: 'abc' }} onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(isWrong('Factor')).toBe(true);
  });

  it('puts focus on the first wrong field of the page, not on the first one that was made', async () => {
    const user = press();
    render(
      <Page
        moreFirst
        start={{ name: 'Pitcher', spares: 'x', factor: 'abc' }}
        onSave={vi.fn()}
        onLeave={vi.fn()}
      />,
    );
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() => expect(isWrong('Spares')).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(field('Factor')));
    expect(more().getAttribute('aria-expanded')).toBe('true');
  });

  it('stays open while a mistake stands in it, and folds once it is corrected', async () => {
    const user = press();
    render(<Page start={{ name: 'Pitcher', factor: 'abc' }} onSave={vi.fn()} onLeave={vi.fn()} />);
    await screen.findByRole('dialog', { name: 'Add an item' });
    await user.click(save());
    await waitFor(() => expect(isWrong('Factor')).toBe(true));

    await user.click(more());
    expect(more().getAttribute('aria-expanded')).toBe('true');
    expect(folded()).toBe(false);

    await user.clear(field('Factor'));
    await user.type(field('Factor'), '0,7');
    await waitFor(() => expect(isWrong('Factor')).toBe(false));
    await user.click(more());
    expect(more().getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(folded()).toBe(true));
  });
});

describe('a form in a dialog', () => {
  it('is a dialog named by its title, with its first field in focus', async () => {
    render(<Page onSave={vi.fn()} onLeave={vi.fn()} />);
    const dialog = await screen.findByRole('dialog', { name: 'Add an item' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toBe(field('Name'));
    await waitFor(() => expect(document.activeElement).toBe(field('Name')));
  });
});
