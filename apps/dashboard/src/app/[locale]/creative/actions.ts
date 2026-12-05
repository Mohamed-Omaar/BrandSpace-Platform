'use server';

import { randomUUID } from 'node:crypto';
import {
  BRAND_COLOUR_BALANCE_PERMISSION,
  saveBrandColourBalance,
} from '@brandspace/creative/brand-colour-balance';
import { createLogger, internalErrorFields, isAppError } from '@brandspace/shared';
import { inWorkspace, requireWorkspaceAction } from '../../../server/customer-context';

/**
 * 4b (D-627) — "SAVE AS THE BRAND'S DEFAULT" FROM THE IMAGE STUDIO.
 *
 * `brand.manage` (the permission that edits the rest of the brand kit) is
 * required here and again by `saveBrandColourBalance`, with the member's
 * brand scope, inside the workspace transaction so RLS applies. Answers a
 * stable code the screen translates; never an error's own words.
 */

const log = createLogger({ context: { component: 'dashboard.creative.colour-balance' } });

export type SaveColourBalanceResult =
  | { readonly ok: true; readonly outcome: 'saved' | 'unchanged' }
  | {
      readonly ok: false;
      readonly code: 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_FAILED' | 'FAILED';
    };

export async function saveColourBalanceAction(input: {
  readonly locale: string;
  readonly brandId: string;
  readonly colourBalance: unknown;
}): Promise<SaveColourBalanceResult> {
  const locale = input.locale === 'ar' ? 'ar' : 'en';
  // OUTSIDE the try: a signed-out visitor is redirected, and that must not be caught.
  const session = await requireWorkspaceAction(locale, BRAND_COLOUR_BALANCE_PERMISSION).catch(
    (error: unknown) => {
      if (isAppError(error) && error.code === 'FORBIDDEN') return null;
      throw error;
    },
  );
  if (!session) return { ok: false, code: 'FORBIDDEN' };
  try {
    const saved = await inWorkspace(session.workspace.workspaceId, ({ db }) =>
      saveBrandColourBalance(db, {
        workspaceId: session.workspace.workspaceId,
        actorUserId: session.customer.userId,
        permissionKeys: session.workspace.permissionKeys,
        brandScope: session.workspace.brandScope,
        brandId: String(input.brandId ?? ''),
        colourBalance: input.colourBalance,
      }),
    );
    return { ok: true, outcome: saved.outcome };
  } catch (error: unknown) {
    if (
      isAppError(error) &&
      (error.code === 'FORBIDDEN' ||
        error.code === 'NOT_FOUND' ||
        error.code === 'VALIDATION_FAILED')
    ) {
      return { ok: false, code: error.code };
    }
    log.warn('colour balance save failed', {
      correlationId: randomUUID(),
      ...internalErrorFields(error),
    });
    return { ok: false, code: 'FAILED' };
  }
}
