import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const baseUrl = process.env.BINDLE_CONSOLE_URL ?? 'http://127.0.0.1:3000';
const outputDir = new URL('../playwright-artifacts/', import.meta.url).pathname;

await mkdir(outputDir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const errors = [];

page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning') {
    errors.push({ type: message.type(), text: message.text(), location: message.location() });
  }
});
page.on('pageerror', (error) => {
  errors.push({ type: 'pageerror', text: error.message, stack: error.stack });
});

await context.tracing.start({ screenshots: true, snapshots: true, sources: true });

await page.goto(`${baseUrl}/evals`, { waitUntil: 'networkidle' });
await page.screenshot({ path: `${outputDir}evals.png`, fullPage: true });

const createCheck = page.getByRole('button', { name: 'Create check' });
if (await createCheck.count()) {
  await createCheck.click();
  await page.screenshot({ path: `${outputDir}evals-create-check.png`, fullPage: true });

  // The modal intentionally makes the page behind it inert. Close it before
  // exercising the checks search field so this audit tests the actual page
  // controls instead of an inaccessible background surface.
  const closeDialog = page.getByRole('button', { name: /close/i });
  if (await closeDialog.count()) {
    await closeDialog.click();
    await page.locator('[role="dialog"]').waitFor({ state: 'hidden' }).catch(() => {});
  } else {
    await page.keyboard.press('Escape');
  }
}

const search = page.getByRole('searchbox', { name: 'Search checks' });
if (await search.count()) {
  await search.fill('refund');
  await page.screenshot({ path: `${outputDir}evals-search.png`, fullPage: true });
}

await page.keyboard.press('Escape');
await context.tracing.stop({ path: `${outputDir}evals-trace.zip` });
await writeFile(`${outputDir}browser-errors.json`, `${JSON.stringify(errors, null, 2)}\n`);
await browser.close();

console.log(`Artifacts written to ${outputDir}`);
