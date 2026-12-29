import { expect, furnish, test, watch } from './fixtures';

const LOADS = 5;

// No limit is set on it: a reading on one machine with no network says nothing of a real one
// (R-NFR-1). It is there to be compared with the last run's.
test('prints the median LCP of Supplies', async ({ browser, userId, device }) => {
  await furnish(device);
  const readings: number[] = [];
  for (let i = 0; i < LOADS; i++) {
    // Anew each time, so that nothing is in the browser's cache.
    const context = await browser.newContext();
    const isAllHere = watch(context);
    const page = await context.newPage();
    await page.goto(`/enter/${userId}`);
    await page.goto('/supplies');
    await expect(page.getByRole('link', { name: 'Water filter' })).toBeVisible();
    readings.push(
      await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            new PerformanceObserver((list) => resolve(list.getEntries().at(-1)!.startTime)).observe(
              {
                type: 'largest-contentful-paint',
                buffered: true,
              },
            );
          }),
      ),
    );
    isAllHere();
    await context.close();
  }
  readings.sort((a, b) => a - b);
  const [median, ...all] = [readings[Math.floor(LOADS / 2)]!, ...readings].map(Math.round);
  console.log(`LCP of /supplies: median ${median} ms of ${all.join(', ')} ms`);
});
