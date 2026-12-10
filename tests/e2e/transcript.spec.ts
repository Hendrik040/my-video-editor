import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('seek, annotate and cut a word range, restore marks and export a linked timeline', async ({
  page,
  request,
}) => {
  const projects = await (await request.get('/api/library')).json();
  const project = projects.find((p: { name: string }) => p.name === 'Transcript fixture');
  const id = project.assets[0].id;
  await page.goto('/?cut=' + id);
  const panel = page.getByRole('region', { name: 'Transcript', exact: true });
  const word = (name: string) => panel.getByRole('button', { name, exact: true });
  await word('this').click();
  await expect
    .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeCloseTo(1.6, 3);
  const first = (await word('First').boundingBox())!;
  const last = (await word('aside.').boundingBox())!;
  await page.mouse.move(first.x + 1, first.y + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width - 1, last.y + last.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(panel.locator('.spoken-word.selected')).toHaveCount(5);
  await panel.getByRole('button', { name: 'Clear passage selection' }).click();
  await word('Trim').click();
  await word('aside.').click({ modifiers: ['Shift'] });
  await panel.getByLabel('Passage comment').fill('Tighten this explanation.');
  await panel.getByRole('button', { name: 'Save comment' }).click();
  await expect(
    page.getByRole('article').getByText('Trim this aside.', { exact: true }),
  ).toBeVisible();
  await expect(panel.getByRole('button', { name: /Export Premiere/ })).toHaveCount(0);
  await word('aside.').click();
  await panel.getByRole('button', { name: 'Choose end word' }).click();
  await word('Trim').click();
  await panel.getByRole('button', { name: 'Mark for cut' }).click();
  await expect(page.getByText('Passage marked for cut.')).toBeVisible();
  await page.reload();
  await expect(word('this')).toHaveClass(/cut-mark/);
  const event = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export Premiere timeline (1)' }).click();
  const xml = await readFile((await (await event).path())!, 'utf8');
  const timeline = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return {
      error: !!doc.querySelector('parsererror'),
      video: [...doc.querySelectorAll('sequence > media > video > track > clipitem')].map((c) =>
        ['start', 'end', 'in', 'out'].map((k) => Number(c.querySelector(k)?.textContent)),
      ),
      audio: doc.querySelectorAll('sequence > media > audio > track > clipitem').length,
    };
  }, xml);
  expect(timeline).toEqual({
    error: false,
    video: [
      [0, 38, 0, 38],
      [38, 83, 75, 120],
    ],
    audio: 2,
  });
  const feedback = await (
    await request.get('/api/projects/' + project.id + '/feedback?format=json')
  ).json();
  const marked = feedback.assets[0].comments.find(
    (c: { passage?: { cut: boolean } }) => c.passage?.cut,
  );
  expect([marked.time, marked.endTime, marked.passage.text]).toEqual([
    1.25,
    2.5,
    'Trim this aside.',
  ]);
  await page
    .getByRole('article')
    .filter({ hasText: 'Cut this passage.' })
    .getByRole('button', { name: 'Resolve note' })
    .click();
  await expect(panel.getByRole('button', { name: /Export Premiere/ })).toHaveCount(0);
  await expect(word('this')).toHaveClass(/note-mark/);
  await panel.getByRole('button', { name: /Transcript.*words/ }).click();
  await expect(word('Trim')).toHaveCount(0);
});

test('the transcript follows playback, paused seeks and reopening without moving the page', async ({
  page,
  request,
}) => {
  const projects = await (await request.get('/api/library')).json();
  const id = projects.find((p: { name: string }) => p.name === 'Transcript fixture').assets[0].id;
  const words = Array.from({ length: 320 }, (_, i) => ({
    text: 'Word-' + i + '.',
    start: i / 100 + (i >= 160 ? 0.6 : 0),
    end: (i + 1) / 100 + (i >= 160 ? 0.6 : 0),
  }));
  await page.route('**/api/assets/' + id + '/transcript', (route) =>
    route.fulfill({ json: { status: 'ready', words } }),
  );
  await page.goto('/?cut=' + id + '&t=3.5');
  const scroller = page.locator('.transcript-scroll');
  const video = page.locator('video');
  const slider = page.getByRole('slider', { name: 'Video playhead' });
  const toggle = page.getByRole('button', { name: /Transcript.*words/ });
  async function wordVisible(index: number) {
    return scroller.evaluate((box, i) => {
      const rect = box.querySelector('[data-word="' + i + '"]')!.getBoundingClientRect();
      const bounds = box.getBoundingClientRect();
      return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
    }, index);
  }
  await expect.poll(() => wordVisible(290)).toBe(true);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await slider.focus();
  const pageTop = await page.evaluate(() => window.scrollY);
  await slider.press('Home');
  await expect.poll(() => wordVisible(0)).toBe(true);
  await slider.press('End');
  await expect.poll(() => wordVisible(319)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(pageTop);
  await toggle.click();
  await slider.press('Home');
  await toggle.click();
  await expect.poll(() => wordVisible(0)).toBe(true);
  await page.getByRole('button', { name: 'Play video', exact: true }).click();
  await expect
    .poll(() => video.evaluate((el) => (el as HTMLVideoElement).currentTime))
    .toBeGreaterThan(1.3);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect
    .poll(() =>
      scroller.evaluate((el) => {
        const word = el.querySelector('.speaking');
        if (!word) return false;
        const bounds = el.getBoundingClientRect(),
          rect = word.getBoundingClientRect();
        return rect.top >= bounds.top && rect.bottom <= bounds.bottom;
      }),
    )
    .toBe(true);
});
