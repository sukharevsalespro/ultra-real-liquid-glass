import { SSR_NEXT_DEV_URL, SSR_NEXT_URL } from '../targets';
import { expect, seriousAxeViolations, test } from './fixtures';

const servers = [
  { name: 'production build', url: SSR_NEXT_URL },
  { name: 'development server', url: SSR_NEXT_DEV_URL },
];

for (const { name, url } of servers) {
  test.describe(`ssr-next, ${name}`, () => {
    test('server response already contains the library output', async ({ request }) => {
      const response = await request.get(url);
      const html = await response.text();

      expect(response.status()).toBe(200);
      expect(html).toContain('data-hydrated="false"');
      expect(html).toMatch(/data-testid="library-version">\d+\.\d+\.\d+/);
    });

    test('a Server Component reads plain values and gets components and hooks as client references', async ({
      page,
    }) => {
      await page.goto(url);

      await expect(page.getByTestId('server-library-version')).toHaveText(/^\d+\.\d+\.\d+/);

      const exports = await page
        .getByTestId('server-exports')
        .locator('[data-export]')
        .evaluateAll((items) =>
          items.map((item) => [item.getAttribute('data-export'), item.getAttribute('data-kind')]),
        );
      const expected = exports.map(([exportName]) => [
        exportName,
        /^(?:use)?[A-Z][a-z]/.test(exportName ?? '') ? 'client-reference' : 'plain',
      ]);

      expect(exports).toContainEqual(['VERSION', 'plain']);
      expect(exports).toEqual(expected);
    });

    test('hydrates without hydration or console errors', async ({ page, pageErrors }) => {
      await page.goto(url);

      await expect(page.getByTestId('library-probe')).toHaveAttribute('data-hydrated', 'true');
      await expect(page.getByTestId('webgl-entry')).toHaveText('loaded');
      expect(pageErrors).toEqual([]);
    });
  });
}

test.describe('ssr-next, production build', () => {
  test('has no serious or critical axe violations', async ({ page }) => {
    await page.goto(SSR_NEXT_URL);
    await expect(page.getByTestId('library-probe')).toHaveAttribute('data-hydrated', 'true');

    expect(await seriousAxeViolations(page)).toEqual([]);
  });
});

test.describe('ssr-next, hydration check itself', () => {
  test('the development server reports attribute and style mismatches', async ({
    page,
    pageErrors,
  }) => {
    await page.goto(`${SSR_NEXT_DEV_URL}/hydration-canary`);
    await expect(page.getByTestId('hydration-canary')).toBeVisible();

    await expect.poll(() => pageErrors.join('\n')).toContain('data-glass-renderer');
    expect(pageErrors.join('\n')).toContain('--glass-frost');
  });
});
