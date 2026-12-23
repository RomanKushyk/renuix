// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';

// The page's policy allows no `eval`, and Zod tries one as soon as a schema is built, which is when
// core is imported: the browser reports it, though nothing breaks (infra/template.yaml).
it('the page builds no code from text', async () => {
  const built = vi.fn();
  const RealFunction = globalThis.Function;
  vi.stubGlobal(
    'Function',
    new Proxy(RealFunction, {
      construct(target, args) {
        built(...args);
        return Reflect.construct(target, args);
      },
    }),
  );
  // The specimen measures its paths, and jsdom has no layout.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  document.body.innerHTML = '<div id="root"></div>';
  await import('./main');
  const { NodeSchema } = await import('@renuix/core');
  NodeSchema.safeParse({});
  expect(built).not.toHaveBeenCalled();
});
