import { expect, type Page } from '@playwright/test';
import { DASHBOARD_BASE_URL } from './apps';

/** My Space (D-628), as its specs open it and add to it. */

export async function open(page: Page, locale = 'en', query = ''): Promise<void> {
  await page.goto(`${DASHBOARD_BASE_URL}/${locale}/my-space${query}`);
  await expect(page.getByTestId('my-space-grid')).toHaveAttribute('data-placed', '');
  await expect(page.getByTestId('my-space-grid')).toHaveAttribute('data-drag-ready', '');
}

export const widget = (page: Page, id: string) => page.getByTestId(`my-space-widget-${id}`);

export async function addTask(
  page: Page,
  title: string,
  more: { date?: string; time?: string; important?: boolean } = {},
): Promise<void> {
  await page.getByTestId('my-space-add-task').click();
  await page.getByTestId('my-space-item-title').fill(title);
  if (more.date !== undefined) await page.getByTestId('my-space-item-date').fill(more.date);
  if (more.time) await page.getByTestId('my-space-item-time').fill(more.time);
  if (more.important) await page.getByTestId('my-space-item-important').check();
  await page.getByTestId('my-space-item-save').click();
  await expect(page.getByTestId('my-space-item-dialog')).toHaveCount(0);
}
