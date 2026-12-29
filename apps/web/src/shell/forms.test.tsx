// @vitest-environment jsdom
import {
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { Field } from '../parts/field';
import { FormSheet, useMistakes, useTypedForm } from '../parts/form';
import { More } from '../parts/more';
import { type Message, UndoMessage, follows } from '../parts/undo-message';
import { optional, typedCount, typedFactor, typedName } from '../typed';
import { WithForms, useOpenForm } from './forms';

const schema = z.object({
  name: typedName,
  spares: optional(typedCount),
  factor: optional(typedFactor),
});

/** A form with a name, a number and More: what a form is, for what the host does with it. */
function ItemForm() {
  const form = useTypedForm(schema, { name: '', spares: '', factor: '' });
  const mistake = useMistakes(form);
  const name = useWatch({ control: form.control, name: 'name' });
  return (
    <FormSheet form={form} title="Add an item" name={name} save="Save" onSave={() => {}}>
      <Field label="Name" {...form.register('name')} error={mistake('name')} />
      <Field
        label="Spares"
        inputMode="numeric"
        {...form.register('spares')}
        error={mistake('spares')}
      />
      <More hasMistake={mistake('factor') !== undefined}>
        <Field label="Factor" {...form.register('factor')} error={mistake('factor')} />
      </More>
    </FormSheet>
  );
}

function Screen({ name }: { name: string }) {
  const open = useOpenForm();
  return (
    <>
      <h1>{name}</h1>
      <button onClick={() => open(<ItemForm />)}>Add</button>
    </>
  );
}

/** What the forms were told to say, and the undo of a delete that is standing. */
const said = vi.fn<(message: Message) => void>();
const bagUndo = vi.fn();

/** Holds the message as a screen does: a form closed with text is no change to a delete's. */
function Root() {
  const [message, setMessage] = useState<Message>();
  const say = (next: Message) => {
    said(next);
    setMessage((was) => follows(was, next));
  };
  return (
    <WithForms say={say}>
      <button onClick={() => say({ kind: 'deleted', name: 'Bag', undo: bagUndo })}>
        Delete the bag
      </button>
      <Outlet />
      <UndoMessage message={message} onClose={() => setMessage(undefined)} />
    </WithForms>
  );
}

/** Two small screens on the browser's own history, which the real one moves with Back. */
function makeRouter() {
  const root = createRootRoute({ component: Root });
  const [supplies, rooms] = [
    ['/supplies', 'Supplies'],
    ['/rooms', 'Rooms'],
  ].map(([path, name]) =>
    createRoute({
      getParentRoute: () => root,
      path: path!,
      component: () => <Screen name={name!} />,
    }),
  );
  return createRouter({
    routeTree: root.addChildren([supplies!, rooms!]),
    history: createBrowserHistory(),
  });
}

let router: ReturnType<typeof makeRouter> | undefined;
const mount = async (address = '/supplies') => {
  window.history.replaceState(null, '', address);
  router = makeRouter();
  render(<RouterProvider router={router} />);
  await screen.findByRole('heading', { name: 'Supplies' });
  return router;
};
const goTo = async (to: '/supplies' | '/rooms') => {
  await act(() => router!.navigate({ to }));
  await screen.findByRole('heading', { name: to === '/rooms' ? 'Rooms' : 'Supplies' });
};
const press = () => userEvent.setup({ pointerEventsCheck: 0 });
type User = ReturnType<typeof press>;
const field = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name });
const dialog = () => screen.queryByRole('dialog', { name: 'Add an item' });
const opened = async (user: User) => {
  await user.click(screen.getByRole('button', { name: 'Add' }));
  await screen.findByRole('dialog', { name: 'Add an item' });
};
// A message standing in the dialog has a Close of its own, after the form's.
const closeByButton = (user: User) =>
  user.click(within(screen.getByRole('dialog')).getAllByRole('button', { name: 'Close' })[0]!);
const closeByEscape = (user: User) => user.keyboard('{Escape}');
/** jsdom plays no animation, so a message that leaves stays in the page, closed. */
const isSaid = (words: string) =>
  screen.queryByText(words)?.closest('[data-state]')?.getAttribute('data-state') === 'open';
const gone = () => waitFor(() => expect(dialog()).toBeNull());
const where = () => window.location.pathname;
/** The browser's Back: it takes a turn, as it does in a browser. */
const back = () => act(async () => window.history.back());
const unsaved = (name: string) => ({ kind: 'unsaved', name, undo: expect.any(Function) });

beforeEach(() => {
  said.mockClear();
  bagUndo.mockClear();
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
  // The router scrolls to the top after a navigation, which jsdom has no way to do.
  vi.stubGlobal('scrollTo', () => {});
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en']);
});
afterEach(() => {
  cleanup();
  router?.history.destroy();
  router = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a form left with text in it', () => {
  it('says nothing when nothing was typed', async () => {
    const user = press();
    await mount();
    await opened(user);
    await closeByButton(user);
    await gone();
    expect(said).not.toHaveBeenCalled();
    expect(screen.queryByText(/not saved/)).toBeNull();
  });

  it.each([
    ['its Close button', closeByButton],
    ['Escape', closeByEscape],
  ])('by %s offers the text back, in the name that was typed', async (_, leave) => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await leave(user);
    await gone();
    expect(said).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith(unsaved('Pitcher cartridge'));
    expect(await screen.findByText('Pitcher cartridge not saved')).toBeTruthy();
  });

  it('names the form by its title when only another field was typed in', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Spares'), '4');
    await closeByButton(user);
    await gone();
    expect(said).toHaveBeenCalledWith(unsaved('Add an item'));
    expect(await screen.findByText('Add an item not saved')).toBeTruthy();
  });

  it('says nothing after a save', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await gone();
    expect(said).not.toHaveBeenCalled();
  });

  it('is not what a new form opens with: Add gives an empty one', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await closeByButton(user);
    await gone();
    await opened(user);
    expect(field('Name').value).toBe('');
  });

  it('comes back with its text, its mistakes and its More as they were, by Undo', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await user.type(field('Spares'), 'x');
    await user.click(screen.getByRole('button', { name: 'More' }));
    await user.type(field('Factor'), '0,7');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(field('Spares').getAttribute('aria-invalid')).toBe('true'));
    await closeByButton(user);
    await gone();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));

    await screen.findByRole('dialog', { name: 'Add an item' });
    expect(field('Name').value).toBe('Pitcher cartridge');
    expect(field('Spares').value).toBe('x');
    expect(
      screen.getByRole('textbox', {
        name: 'Spares',
        description: 'Enter a whole number, 0 or more.',
      }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'More' }).getAttribute('aria-expanded')).toBe('true');
    expect(field('Factor').value).toBe('0,7');
    // The message has done its work.
    expect(isSaid('Pitcher cartridge not saved')).toBe(false);
  });

  it('is a form like any other when it comes back: it can be saved, or closed again', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await closeByButton(user);
    await gone();
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByRole('dialog', { name: 'Add an item' });
    said.mockClear();

    await user.type(field('Spares'), '4');
    await closeByEscape(user);
    await gone();
    expect(said).toHaveBeenCalledWith(unsaved('Pitcher cartridge'));
  });
});

describe('a form offered back while another is open', () => {
  it('takes its place, and what was typed in the other is offered in turn', async () => {
    const user = press();
    await mount();
    await opened(user);
    await user.type(field('Name'), 'Pitcher');
    await closeByButton(user);
    await gone();
    await opened(user);
    await user.type(field('Name'), 'Bag');
    await user.click(screen.getByRole('button', { name: 'Undo' }));

    await waitFor(() => expect(field('Name').value).toBe('Pitcher'));
    expect(await screen.findByText('Bag not saved')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(field('Name').value).toBe('Bag'));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });
});

describe('a form left with text in it while a delete can still be undone', () => {
  it('leaves the delete’s message where it is, and its Undo working', async () => {
    const user = press();
    await mount();
    await user.click(screen.getByRole('button', { name: 'Delete the bag' }));
    expect(await screen.findByText('Bag deleted')).toBeTruthy();

    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await closeByButton(user);
    await gone();

    expect(await screen.findByText('Bag deleted')).toBeTruthy();
    expect(screen.queryByText(/not saved/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(bagUndo).toHaveBeenCalledTimes(1);
  });

  it('offers the text again once the delete is gone', async () => {
    const user = press();
    await mount();
    await user.click(screen.getByRole('button', { name: 'Delete the bag' }));
    await screen.findByText('Bag deleted');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(isSaid('Bag deleted')).toBe(false));

    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await closeByButton(user);
    await gone();
    expect(await screen.findByText('Pitcher cartridge not saved')).toBeTruthy();
  });
});

describe('the browser’s Back while a form is open', () => {
  it('closes the form alone, and the address stays', async () => {
    const user = press();
    await mount();
    await goTo('/rooms');
    await opened(user);
    await back();

    await gone();
    await waitFor(() => expect(where()).toBe('/rooms'));
    expect(router!.state.location.pathname).toBe('/rooms');
    expect(screen.getByRole('heading', { name: 'Rooms' })).toBeTruthy();
    // Nothing is still on its way: the page does not go back a moment later.
    await act(() => new Promise((next) => setTimeout(next, 100)));
    expect(where()).toBe('/rooms');
    expect(said).not.toHaveBeenCalled();
  });

  it('offers the text that was typed back', async () => {
    const user = press();
    await mount();
    await goTo('/rooms');
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await back();

    await gone();
    await waitFor(() => expect(where()).toBe('/rooms'));
    expect(said).toHaveBeenCalledTimes(1);
    expect(said).toHaveBeenCalledWith(unsaved('Pitcher cartridge'));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByRole('dialog', { name: 'Add an item' });
    expect(field('Name').value).toBe('Pitcher cartridge');
    expect(where()).toBe('/rooms');
  });

  it('closes the form alone on the first page of a visit too, where it would leave the app', async () => {
    const user = press();
    await mount('/supplies?group=rooms#list');
    expect(router!.history.canGoBack()).toBe(false);
    await opened(user);
    await waitFor(() => expect(router!.history.canGoBack()).toBe(true));
    await user.type(field('Name'), 'Pitcher cartridge');
    await back();

    await gone();
    expect(said).toHaveBeenCalledWith(unsaved('Pitcher cartridge'));
    await waitFor(() => expect(router!.history.canGoBack()).toBe(true));
    expect(window.location.href).toMatch(/\/supplies\?group=rooms#list$/);

    // Back once more, to the first page itself, and the form is given back there.
    await back();
    await waitFor(() => expect(router!.history.canGoBack()).toBe(false));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByRole('dialog', { name: 'Add an item' });
    await waitFor(() => expect(router!.history.canGoBack()).toBe(true));
  });

  it('goes on as usual once no form is open: a form closed or saved takes nothing from it', async () => {
    const user = press();
    await mount();
    await goTo('/rooms');
    await opened(user);
    await closeByButton(user);
    await gone();
    await back();
    await waitFor(() => expect(where()).toBe('/supplies'));
    await screen.findByRole('heading', { name: 'Supplies' });
  });

  it('is left alone when no form was ever open', async () => {
    await mount();
    await goTo('/rooms');
    await back();
    await waitFor(() => expect(where()).toBe('/supplies'));
  });
});

describe('other navigation while a form is open', () => {
  it('closes the form and goes on', async () => {
    const user = press();
    await mount();
    await goTo('/rooms');
    await opened(user);
    await user.type(field('Name'), 'Pitcher cartridge');
    await goTo('/supplies');

    await gone();
    expect(where()).toBe('/supplies');
    expect(screen.getByRole('heading', { name: 'Supplies' })).toBeTruthy();
  });
});
