import {test, expect} from '@playwright/test';

const source = (page) => page.locator('#draft .ql-editor');
const revised = (page) => page.locator('#revision .ql-editor');

async function mockModels(page) {
  await page.route('**/api/status', route => route.fulfill({json: {available: true, models: ['test-local']}}));
}

async function selectMode(page, mode) {
  await page.getByRole('radio', {name: mode, exact: true}).click();
}

async function replaceDraft(page, text) {
  await source(page).fill(text);
}

test('local audit selects an exact span after Unicode text', async ({page}) => {
  await mockModels(page);
  await page.goto('/');
  await expect(source(page)).toContainText('The pump failed');
  await replaceDraft(page, '🙂 We saw the the screen.');
  await expect(page.locator('#style-count')).toHaveText('1');
  await page.getByRole('button', {name: /Repeated word/i}).click();
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('the the');
  await expect(source(page)).toHaveText('🙂 We saw the the screen.');
});

test('review keeps source, sends voice reference, and fix can be accepted', async ({page}) => {
  const sentence = 'We saw the the screen.';
  const corrected = 'We saw the screen.';
  await mockModels(page);
  await page.route('**/api/review', async route => {
    const body = route.request().postDataJSON();
    expect(body.text).toBe(sentence);
    expect(body.reference).toBe('A direct, conversational voice.');
    await route.fulfill({json: {findings: [{id: 'model-1', kind: 'model: contextual review', severity: 'review', line: 1, column: 8, start: 7, end: 14, excerpt: 'the the', description: 'Remove the second occurrence.'}]}});
  });
  await page.route('**/api/rewrite', async route => {
    const body = route.request().postDataJSON();
    expect(body.text).toBe(sentence);
    expect(body.reference).toBe('A direct, conversational voice.');
    const analysis = await page.request.post('/api/analyze', {data: {text: corrected}}).then(response => response.json());
    await route.fulfill({json: {text: corrected, analysis}});
  });
  await page.goto('/');
  await expect(source(page)).toContainText('The pump failed');
  await replaceDraft(page, sentence);
  await page.getByRole('button', {name: /voice reference/i}).click();
  await page.locator('#reference-text').fill('A direct, conversational voice.');
  await page.locator('#run-model').click();
  await expect(page.getByText('Remove the second occurrence.')).toBeVisible();
  await expect(source(page)).toHaveText(sentence);
  await selectMode(page, 'Fix');
  await page.locator('#run-model').click();
  await expect(page.locator('#accept-revision')).toBeEnabled();
  await expect(source(page)).toHaveText(sentence);
  await page.locator('#compare-revision').click();
  await expect(revised(page)).toHaveText(corrected);
  await page.locator('#accept-revision').click();
  await expect(source(page)).toHaveText(corrected);
  await expect(page.locator('#style-count')).toHaveText('0');
});

test('phone layout and offline manual editing', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('**/api/status', route => route.fulfill({json: {available: false, models: []}}));
  await page.goto('/');
  await expect(source(page)).toContainText('The pump failed');
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(page.locator('#run-model')).toBeDisabled();
  await replaceDraft(page, 'We saw the the screen.');
  await expect(page.locator('#style-count')).toHaveText('1');
  await selectMode(page, 'Fix');
  await page.getByRole('button', {name: /apply.*revision/i}).click();
  await expect(source(page)).toHaveText('We saw the the screen.');
  await expect(page.locator('#accept-revision')).toBeEnabled();
  await page.locator('#accept-revision').click();
  await expect(source(page)).toHaveText('We saw the screen.');
});

test('a revision created from an older draft requires confirmation', async ({page}) => {
    await mockModels(page);
    await page.goto('/');
    await expect(source(page)).toContainText('The pump failed');
    await replaceDraft(page, 'The original text.');
    await selectMode(page, 'Fix');
    await page.getByRole('button', {name: /start from draft/i}).click();
    await expect(revised(page)).toHaveText('The original text.');
    await revised(page).fill('');
    await expect(revised(page)).toBeVisible();
    await revised(page).fill('A proposed edit.');
    await replaceDraft(page, 'A newer draft.');
    await page.locator('#accept-revision').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(source(page)).toHaveText('A newer draft.');
    await page.locator('#accept-revision').click();
    await dialog.getByRole('button', {name: 'Use revision'}).click();
    await expect(source(page)).toHaveText('A proposed edit.');
});
