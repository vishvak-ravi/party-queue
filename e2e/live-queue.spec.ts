import { expect, test, type Browser } from '@playwright/test';

// Each guest gets their own browser context: separate cookies, storage and
// connections, like two different phones.
async function joinAsGuest(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip' }).click();
  // Wait for the first snapshot from the event stream.
  await expect(page.getByRole('region', { name: 'Queue' })).not.toContainText('Loading');
  return page;
}

test("a guest sees another guest's song appear without reloading", async ({ browser }) => {
  const alice = await joinAsGuest(browser);
  const bob = await joinAsGuest(browser);

  const bobQueue = bob.getByRole('region', { name: 'Queue' }).getByRole('listitem');
  const before = await bobQueue.count();
  // Lost if the page reloads, so it proves the update was pushed.
  await bob.evaluate(() => ((window as any).__sameLoad = true));

  // The e2e store keeps songs between runs, and a song already in the queue
  // can't be added again, so pick the first one whose Add button is enabled.
  const song = alice
    .getByRole('main')
    .getByRole('listitem')
    .filter({ has: alice.getByRole('button', { name: /^Add .* to the queue$/, disabled: false }) })
    .first();
  const title = await song.locator('.title').innerText();
  await song.getByRole('button', { name: `Add ${title} to the queue` }).click();

  await expect(bobQueue).toHaveCount(before + 1);
  await expect(bobQueue.last()).toContainText(title);
  expect(await bob.evaluate(() => (window as any).__sameLoad)).toBe(true);

  // Alice sees her own request the same way.
  await expect(alice.getByRole('region', { name: 'Queue' }).getByRole('listitem')).toHaveCount(before + 1);
});
