import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Waits until the Copilot answers `question`: it is on screen, and the last
 * message after it is an answer.
 *
 * NEVER A COUNT OF THE COPILOT'S MESSAGES. Its greeting is one of them and goes
 * with the first question, so one greeting and one answer are the same number.
 */
export async function answered(within: Page | Locator, question: string): Promise<void> {
  await expect(
    within.getByTestId('copilot-message-user').filter({ hasText: question }),
  ).toBeVisible();
  await expect(within.getByTestId(/^copilot-message-(user|assistant)$/).last()).toHaveAttribute(
    'data-testid',
    'copilot-message-assistant',
    { timeout: 60_000 },
  );
}
