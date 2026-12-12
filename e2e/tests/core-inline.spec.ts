import { stand } from './core-pixels';
import { expect, test } from './fixtures';

// Glass on inline elements: an inline box is no containing block for the layers and a
// ResizeObserver reports it as 0 × 0, so the core lays such an element out as an inline block.

test('a link and a span in running text get their layers on themselves, with maps and highlight', async ({
  page,
  browserName,
  pageErrors,
}) => {
  await page.goto(stand('inline', { lightFollowsPointer: 0 }));
  for (const id of ['glass', 'glass-span']) {
    const host = page.getByTestId(id);
    await expect(host.locator('[data-glass-light]')).toBeAttached();
    await expect(host).toHaveCSS('display', 'inline-block');
    const boxes = await host.evaluate((element) => {
      const outer = element.getBoundingClientRect();
      const inner = (element.querySelector('[data-glass-backdrop]') as Element).getBoundingClientRect();
      return { outer: [outer.x, outer.y, outer.width, outer.height], inner: [inner.x, inner.y, inner.width, inner.height] };
    });
    expect(boxes.outer[2]).toBeGreaterThan(30);
    expect(boxes.outer[3]).toBeGreaterThan(15);
    boxes.inner.forEach((value, index) => expect(Math.abs(value - boxes.outer[index])).toBeLessThan(0.5));
    const filter = await host.locator('[data-glass-lens]').evaluate((lens) => getComputedStyle(lens).backdropFilter);
    if (browserName === 'chromium') {
      await expect(host).toHaveAttribute('data-glass-renderer', 'svg');
      expect(filter).toContain('url(');
    } else {
      await expect(host).toHaveAttribute('data-glass-renderer', 'fallback');
      expect(filter).not.toContain('url(');
    }
  }
  expect(pageErrors).toEqual([]);
});
