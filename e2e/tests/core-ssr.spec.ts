import { SSR_NEXT_DEV_URL, SSR_NEXT_URL } from '../targets';
import { expect, test } from './fixtures';

// <Glass> through a real server render: apps/ssr-next renders one from a Server Component.

for (const { name, url } of [
  { name: 'production build', url: SSR_NEXT_URL },
  { name: 'development server', url: SSR_NEXT_DEV_URL },
]) {
  test.describe(`<Glass> in ssr-next, ${name}`, () => {
    test('arrives from the server as fallback markup with its preset applied', async ({ request }) => {
      const html = await (await request.get(url)).text();
      const glass = /<section[^>]*data-testid="server-glass"[^>]*>/.exec(html)?.[0] ?? '';
      const lens = /<span[^>]*data-glass-lens[^>]*>/.exec(html)?.[0] ?? '';

      expect(glass).toContain('data-glass-renderer="fallback"');
      expect(glass).toContain('border-radius:20px');
      // `frosted` was spread into the props by the Server Component: 14 px of frost.
      expect(lens).toContain('-webkit-backdrop-filter:blur(14px)');
      expect(lens.replaceAll('-webkit-backdrop-filter', '')).not.toContain('backdrop-filter');
      expect(html).not.toContain('data-glass-light');
    });

    test('hydrates without errors and then takes the renderer of the browser', async ({
      page,
      pageErrors,
      browserName,
    }) => {
      await page.goto(url);
      const glass = page.getByTestId('server-glass');

      await expect(glass).toHaveAttribute('data-glass-renderer', browserName === 'chromium' ? 'svg' : 'fallback');
      await expect(glass.locator('[data-glass-light]')).toHaveCount(1);
      await expect(glass).toContainText('Rendered on the server');
      expect(pageErrors).toEqual([]);
    });
  });
}

test('before hydration Chromium shows clear glass and Safari the blur', async ({ browser, browserName }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(SSR_NEXT_URL);
  const filters = await page.locator('[data-testid="server-glass"] [data-glass-lens]').evaluate((lens) => {
    const style = getComputedStyle(lens);
    return [style.backdropFilter, style.getPropertyValue('-webkit-backdrop-filter')];
  });
  await context.close();

  // Only the prefixed property is in the server markup. Chromium does not know it, so nothing
  // is blurred there until the SVG renderer takes over; Safari blurs from the first paint.
  if (browserName === 'webkit') expect(filters.join(' ')).toContain('blur(14px)');
  else expect(filters.join(' ')).not.toContain('blur');
});
