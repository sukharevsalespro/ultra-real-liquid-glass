import type { Locator, Page } from '@playwright/test';
import type { Rgb } from './core-pixels';
import { boxOf, shoot, stand } from './core-pixels';
import { expect, seriousAxeViolations, test } from './fixtures';

/** WCAG contrast ratio of two sRGB colours. */
function contrast(a: Rgb, b: Rgb): number {
  const linear = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = ([red, green, blue]: Rgb) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

// Keyboard, focus rings, disabled states and axe for the components, in all three engines.

async function open(page: Page, backdrop: 'photo' | 'grid', width = 390, height = 844) {
  await page.setViewportSize({ width, height });
  await page.goto(stand('components', { backdrop, lightFollowsPointer: 0 }));
  await expect(page.getByRole('tablist', { name: 'Period' })).toBeVisible();
}

/** What a focus ring looks like where it is drawn: on the element, or on the glass a hidden input stands for. */
async function ring(locator: Locator) {
  return locator.evaluate((element) => {
    const shown = element.matches('input') ? element.parentElement?.querySelector('input ~ [data-glass-ring]') : element;
    const style = getComputedStyle(shown ?? element);
    return `${style.outlineStyle} ${style.outlineColor} ${style.outlineWidth}`;
  });
}

const FOCUS_RING = 'solid rgb(255, 255, 255) 2px';

for (const backdrop of ['photo', 'grid'] as const) {
  test(`no serious or critical axe violations over the ${backdrop}, on a phone and on a laptop`, async ({
    page,
    pageErrors,
    browserName,
  }) => {
    await open(page, backdrop);
    // Chromium bends the backdrop through the SVG filter; Firefox and WebKit get the fallback.
    const renderer = browserName === 'chromium' ? 'svg' : 'fallback';
    for (const glass of await page.locator('[data-glass-ui][data-glass-renderer]').all()) {
      await expect(glass).toHaveAttribute('data-glass-renderer', renderer);
    }
    expect(await seriousAxeViolations(page)).toEqual([]);
    await open(page, backdrop, 1440, 900);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toHaveAttribute('data-orientation', 'vertical');
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

test('Tab walks every control once, in reading order, with a visible ring, and skips the disabled ones', async ({
  page,
  browserName,
}) => {
  await open(page, 'grid');
  // WebKit leaves links out of the Tab order unless the user turns on full keyboard access, as
  // Safari does; Option+Tab reaches them. Playwright's WebKit follows that platform convention.
  const linkKey = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  const expected: [key: string, role: string, name: string][] = [
    ['Tab', 'tab', 'Week'],
    ['Tab', 'tabpanel', 'Week'],
    ['Tab', 'switch', 'Light follows the pointer'],
    ['Tab', 'slider', 'Thickness'],
    ['Tab', 'button', 'Continue'],
    ['Tab', 'button', 'Cancel'],
    [linkKey, 'link', 'Home'],
    [linkKey, 'link', 'Search'],
    [linkKey, 'link', 'Library'],
    [linkKey, 'link', 'Profile'],
  ];
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  for (const [key, role, name] of expected) {
    await page.keyboard.press(key);
    const focused = page.locator(':focus');
    await expect(focused, `${role} "${name}" after ${key}`).toHaveCount(1);
    const target = page.getByRole(role as 'tab', { name, exact: true });
    await expect(target).toBeFocused();
    expect(await ring(target), `focus ring of ${role} "${name}"`).toBe(FOCUS_RING);
  }
  await expect(page.getByRole('switch', { name: 'Locked setting' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Disabled' })).toBeDisabled();
});

test('under reduced transparency the selected tab, the current page and the knob stand apart from their bars by 3:1', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'the preference is emulated through the Chrome DevTools Protocol');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  for (const backdrop of ['grid', 'photo'] as const) {
    await open(page, backdrop);
    await expect(page.locator('[data-glass-ui="tablist"]')).toHaveAttribute('data-glass-renderer', 'fallback');
    const shot = await shoot(page);
    for (const part of [
      '[data-glass-ui="tablist"] [data-glass-ui="selection"]',
      '[data-glass-ui="nav"] [data-glass-ui="selection"]',
      '[data-glass-ui="knob"]',
    ]) {
      const locator = page.locator(part);
      for (let index = 0; index < (await locator.count()); index++) {
        const box = await boxOf(locator.nth(index));
        const y = box.y + box.height / 2;
        // The left edge of the part against its bar or track 2 CSS px further out.
        const outside = shot.at(box.x - 2, y);
        const edge = Math.max(...[0.5, 1.25].map((dx) => contrast(shot.at(box.x + dx, y), outside)));
        expect(edge, `${part} #${index} over the ${backdrop}`).toBeGreaterThanOrEqual(3);
      }
    }
  }
});

test('tabs: the arrows, Home and End move the selection and the focus together, and wrap', async ({ page }) => {
  await open(page, 'photo');
  const tab = (name: string) => page.getByRole('tab', { name });
  await tab('Week').focus();
  await page.keyboard.press('ArrowRight');
  await expect(tab('Month')).toBeFocused();
  await expect(tab('Month')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel')).toHaveText(/91 sessions/);
  await page.keyboard.press('ArrowRight');
  await expect(tab('Day')).toBeFocused();
  await page.keyboard.press('End');
  await expect(tab('Month')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
  await expect(tab('Day')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(tab('Month')).toBeFocused();
  await expect(page.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
});

test('slider: the arrows, Page keys, Home and End step the value; the thumb follows', async ({ page }) => {
  await open(page, 'grid');
  const slider = page.getByRole('slider', { name: 'Thickness' });
  const field = page.locator('[data-glass-ui="slider"]').filter({ has: slider });
  const thumb = field.locator('[data-glass-ui="thumb"]');
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('41');
  await expect(page.getByText('41 px')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('39');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('64');
  const end = await thumb.boundingBox();
  const track = await field.boundingBox();
  expect(end && track && Math.abs(end.x + end.width - (track.x + track.width))).toBeLessThan(1);
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  const start = await thumb.boundingBox();
  expect(start && track && Math.abs(start.x - track.x)).toBeLessThan(1);
});

test('slider: a press on the track puts the value under the pointer, as the visible thumb shows it', async ({ page }) => {
  await open(page, 'grid');
  const slider = page.getByRole('slider', { name: 'Thickness' });
  const field = page.locator('[data-glass-ui="slider"]').filter({ has: slider });
  const track = await field.boundingBox();
  if (!track) throw new Error('no slider');
  // A quarter of the way along the travel of the thumb's centre (track less one thumb width).
  await page.mouse.click(track.x + 22 + 0.25 * (track.width - 44), track.y + track.height / 2);
  await expect(slider).toHaveValue('16');
  const thumb = await field.locator('[data-glass-ui="thumb"]').boundingBox();
  expect(thumb && Math.abs(thumb.x + thumb.width / 2 - (track.x + 22 + 0.25 * (track.width - 44)))).toBeLessThan(1.5);
});

test('switch: Space toggles it, the label toggles it, the disabled one stays put', async ({ page }) => {
  await open(page, 'photo');
  const toggle = page.getByRole('switch', { name: 'Light follows the pointer' });
  await expect(toggle).toBeChecked();
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await page.getByText('Light follows the pointer').click();
  await expect(toggle).toBeChecked();
  const locked = page.getByRole('switch', { name: 'Locked setting' });
  // A label of a disabled control is not actionable for Playwright; the click is forced through.
  await page.getByText('Locked setting').click({ force: true });
  await expect(locked).not.toBeChecked();
});

test('buttons: Enter and Space press them, a disabled one does nothing, and a click shows no ring', async ({ page }) => {
  await open(page, 'grid');
  const button = page.getByRole('button', { name: 'Continue' });
  const presses = page.getByTestId('presses');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(presses).toHaveText('1 press');
  await page.keyboard.press('Space');
  await expect(presses).toHaveText('2 presses');
  await page.getByRole('button', { name: 'Disabled' }).click({ force: true });
  await expect(presses).toHaveText('2 presses');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await ring(page.getByRole('button', { name: 'Cancel' }))).not.toBe(FOCUS_RING);
});

test('dock: a click moves the current page and the lens under it', async ({ page }) => {
  await open(page, 'photo');
  const nav = page.getByRole('navigation', { name: 'Sections' });
  await expect(nav.getByRole('link', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
  const lens = nav.locator('[data-glass-selection]');
  const before = await lens.boundingBox();
  await nav.getByRole('link', { name: 'Search' }).click();
  await expect(nav.getByRole('link', { name: 'Search' })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Library' })).not.toHaveAttribute('aria-current', 'page');
  // The lens slides on a spring and comes to rest under the new item.
  await expect
    .poll(async () => {
      const box = await lens.boundingBox();
      const item = await nav.getByRole('link', { name: 'Search' }).boundingBox();
      return box && item ? Math.round(Math.abs(box.x + box.width / 2 - (item.x + item.width / 2))) : -1;
    })
    .toBe(0);
  const after = await lens.boundingBox();
  if (!before || !after) throw new Error('the lens is not rendered');
  expect(after.x).toBeLessThan(before.x);
});

test('a group over a texture merges on one canvas where WebGL2 draws, and keeps every drop as glass of its own elsewhere', async ({
  page,
  pageErrors,
  browserName,
}) => {
  await page.goto(stand('group', { lightFollowsPointer: 0 }));
  const group = page.getByTestId('group');
  const drops = group.locator('[data-glass-ui]');
  await expect(drops).toHaveCount(4);
  // Headless Firefox in the CI image finds no GL driver; Chromium and WebKit draw WebGL2 in software.
  const webgl2 = await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null);
  if (webgl2) {
    await expect(group).toHaveAttribute('data-glass-group', 'webgl');
    expect(await seriousAxeViolations(page)).toEqual([]);
    expect(pageErrors).toEqual([]);
    return;
  }
  // Without WebGL2 nothing pretends to merge.
  await expect(group).toHaveAttribute('data-glass-group', '');
  for (const drop of await drops.all()) {
    await expect(drop.locator('[data-glass-backdrop]')).toHaveCount(1);
    await expect(drop).toHaveAttribute('data-glass-renderer', browserName === 'chromium' ? 'svg' : 'fallback');
  }
  expect(await seriousAxeViolations(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});
