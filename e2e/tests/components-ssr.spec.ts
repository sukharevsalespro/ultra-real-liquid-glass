import { SSR_NEXT_DEV_URL, SSR_NEXT_URL } from '../targets';
import { expect, seriousAxeViolations, test } from './fixtures';

// Every component through a real server render and hydration: apps/ssr-next/app/components renders
// them from a Server Component under a GlassProvider, with a group over a texture from a client one.

for (const { name, url } of [
  { name: 'production build', url: `${SSR_NEXT_URL}/components` },
  { name: 'development server', url: `${SSR_NEXT_DEV_URL}/components` },
]) {
  test.describe(`components in ssr-next, ${name}`, () => {
    test('arrive from the server as controls with their state, on the fallback renderer', async ({ request }) => {
      const html = await (await request.get(url)).text();
      expect(html).toContain('data-hydrated="false"');
      expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*>Week</);
      expect(html).toMatch(/type="checkbox" role="switch"[^>]*checked/);
      expect(html).toContain('data-glass-ui="knob"');
      expect(html).toMatch(/type="range"[^>]*value="40"/);
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('data-glass-group=""');
      expect(html).not.toContain('data-glass-renderer="svg"');
      expect(html).not.toContain('data-glass-renderer="webgl"');
    });

    test('hydrate without hydration or console errors, then take the renderer of the browser and work', async ({
      page,
      pageErrors,
      browserName,
    }) => {
      await page.goto(url);
      await expect(page.getByTestId('library-probe')).toHaveAttribute('data-hydrated', 'true');
      // One stylesheet for all of them, hoisted into the head.
      await expect(page.locator('head style[data-href="ultra-real-liquid-glass"]')).toHaveCount(1);

      const renderer = browserName === 'chromium' ? 'svg' : 'fallback';
      for (const part of ['tablist', 'panel', 'switch', 'knob', 'thumb', 'selection', 'nav']) {
        await expect(page.locator(`[data-glass-ui="${part}"]`).first()).toHaveAttribute('data-glass-renderer', renderer);
      }
      const webgl2 = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
      await expect(page.getByTestId('ssr-group')).toHaveAttribute('data-glass-group', webgl2 ? 'webgl' : '');

      const toggle = page.getByRole('switch', { name: 'Light follows the pointer' });
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await page.getByRole('tab', { name: 'Day' }).click();
      await expect(page.getByRole('tabpanel')).toHaveText(/4 sessions today/);
      await page.getByRole('slider', { name: 'Thickness' }).focus();
      await page.keyboard.press('End');
      await expect(page.getByRole('slider', { name: 'Thickness' })).toHaveValue('64');
      expect(pageErrors).toEqual([]);
    });
  });
}

test('components in ssr-next have no serious or critical axe violations', async ({ page }) => {
  await page.goto(`${SSR_NEXT_URL}/components`);
  await expect(page.getByTestId('library-probe')).toHaveAttribute('data-hydrated', 'true');
  expect(await seriousAxeViolations(page)).toEqual([]);
});
