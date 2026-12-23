// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { createMemoryHistory } from '@tanstack/react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App, createApp } from './app';
import { furnished } from './home/fake-server';
import { language, theme } from './preferences';

beforeEach(() => {
  const server = furnished();
  vi.stubGlobal('fetch', (path: string, init?: RequestInit) => server.fetch(path, init));
  vi.stubGlobal('scrollTo', () => {});
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  vi.unstubAllGlobals();
});

const open = () =>
  render(<App {...createApp(createMemoryHistory({ initialEntries: ['/supplies'] }))} />);
const title = (name: string) => screen.findByRole('heading', { level: 1, name });
const shown = () => document.documentElement.dataset.theme;

it('a chosen language changes the page at once and is kept after a reload', async () => {
  open();
  await title('Supplies');
  act(() => language.choose('uk'));
  await title('Запаси');
  expect(document.title).toBe('Запаси · Renuix');
  expect(document.documentElement.lang).toBe('uk');

  cleanup();
  open();
  await title('Запаси');
});

it('a chosen theme changes the page at once and is kept after a reload', async () => {
  open();
  await title('Supplies');
  expect(shown()).toBeUndefined();
  act(() => theme.choose('dark'));
  expect(shown()).toBe('dark');

  cleanup();
  delete document.documentElement.dataset.theme;
  open();
  await title('Supplies');
  expect(shown()).toBe('dark');

  act(() => theme.choose(null));
  expect(shown()).toBeUndefined();
});

it('what is chosen in another tab is followed', async () => {
  open();
  await title('Supplies');
  localStorage.setItem('renuix.language', 'uk');
  localStorage.setItem('renuix.theme', 'light');
  act(() => window.dispatchEvent(new StorageEvent('storage')));
  await title('Запаси');
  expect(shown()).toBe('light');
});

it('a value that is neither is as good as none', async () => {
  localStorage.setItem('renuix.language', 'fr');
  localStorage.setItem('renuix.theme', 'blue');
  open();
  await title('Supplies');
  expect(shown()).toBeUndefined();
});

// A plain file that runs before the first paint, so it repeats the key and the two values.
it.each([
  ['dark', 'dark'],
  ['light', 'light'],
  ['blue', undefined],
  [null, undefined],
])('public/theme.js draws a stored %s from the start', (stored, drawn) => {
  if (stored === 'light' || stored === 'dark') theme.choose(stored);
  else if (stored) localStorage.setItem('renuix.theme', stored);
  new Function(readFileSync('public/theme.js', 'utf8'))();
  expect(shown()).toBe(drawn);
});

it('a choice the browser refuses to keep lasts until the page is left', async () => {
  open();
  await title('Supplies');
  const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  act(() => language.choose('uk'));
  await title('Запаси');
  refuse.mockRestore();
  act(() => language.choose(null));
  await title('Supplies');
});
