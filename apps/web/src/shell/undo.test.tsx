// @vitest-environment jsdom
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { App, createApp } from '../app';
import { OLENA, TARAS, furnished } from '../home/fake-server';
import { Field } from '../parts/field';
import { FormSheet, useTypedForm } from '../parts/form';
import { typedName } from '../typed';
import { useOpenForm } from './forms';

function NameForm() {
  const form = useTypedForm(z.object({ name: typedName }), { name: '' });
  return (
    <FormSheet form={form} title="New item" name={form.watch('name')} save="Add" onSave={() => {}}>
      <Field label="Name" {...form.register('name')} />
    </FormSheet>
  );
}
// No screen opens a form yet, so one stands in.
vi.mock('../supplies/supplies', () => ({
  Supplies: function Supplies() {
    const open = useOpenForm();
    return (
      <main>
        <h1>Supplies</h1>
        <button onClick={() => open(<NameForm />)}>Open</button>
      </main>
    );
  },
}));

let server: ReturnType<typeof furnished>;
const asked = vi.fn<(path: string) => void>();
beforeEach(() => {
  sessionStorage.clear();
  server = furnished();
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => {
    asked(path);
    return server.fetch(path, init);
  });
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The app with a form closed in it, and the message that gives it back. */
async function closedWithText() {
  const app = createApp(createMemoryHistory({ initialEntries: ['/supplies'] }));
  render(<App {...app} />);
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(await screen.findByRole('button', { name: 'Open' }));
  await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Secret');
  await user.keyboard('{Escape}');
  await screen.findByText('Secret not saved');
  return app;
}
const comeBack = async ({ queryClient }: ReturnType<typeof createApp>) => {
  asked.mockClear();
  act(() => window.dispatchEvent(new Event('visibilitychange')));
  await waitFor(() => expect(asked).toHaveBeenCalledWith('/auth/session'));
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
};

describe('the text of a closed form', () => {
  it('is offered to nobody else who signs in at another tab', async () => {
    server.who = OLENA;
    const app = await closedWithText();
    // With a home of their own, or they would leave the shell for the first one.
    server.who = TARAS;
    server.owner = TARAS.userId;
    await comeBack(app);
    await waitFor(() => expect(screen.queryByText('Secret not saved')).toBeNull());
  });

  it('is still offered to the same person', async () => {
    server.who = OLENA;
    const app = await closedWithText();
    await comeBack(app);
    expect(screen.getByText('Secret not saved')).toBeTruthy();
  });
});
