import type { TenantScopedClient } from '@brandspace/database';
import { writeAuditEvent } from '@brandspace/database';
import {
  AppError,
  brandInScope,
  colourBalanceOf,
  colourBalanceSchema,
  sameColourBalance,
  type ColourBalance,
} from '@brandspace/shared';

/**
 * 4b (D-627) — "SAVE AS THE BRAND'S DEFAULT": the brand's own colour balance.
 *
 * WHO. The same permission that edits the rest of the brand kit
 * (`brand.manage`, as Look & voice requires), checked here as well as by the
 * caller, and the member's brand scope BEFORE anything is read. A brand in
 * another workspace, deleted, or outside the member's scope is the same
 * `NOT_FOUND` as one that does not exist (CLAUDE.md §2.1): the tenant client
 * and RLS make another workspace's row invisible, so the read below cannot
 * tell the cases apart either.
 *
 * WHAT. Validated by `colourBalanceSchema` (whole multiples of 5, adding up to
 * 100) and again by the brand row's CHECK `brand_colourBalance_valid`.
 *
 * IDEMPOTENT. Saving the split the brand already holds changes nothing and
 * writes no second audit event; a change writes `brand.colour_balance_updated`
 * with the split before and after.
 */

export const BRAND_COLOUR_BALANCE_PERMISSION = 'brand.manage';

export interface SaveBrandColourBalanceInput {
  readonly workspaceId: string;
  readonly actorUserId: string;
  readonly permissionKeys: readonly string[];
  readonly brandScope: readonly string[];
  readonly brandId: string;
  readonly colourBalance: unknown;
}

export type SaveBrandColourBalanceOutcome = 'saved' | 'unchanged';

export async function saveBrandColourBalance(
  db: TenantScopedClient,
  input: SaveBrandColourBalanceInput,
): Promise<{ readonly outcome: SaveBrandColourBalanceOutcome; readonly value: ColourBalance }> {
  if (!input.permissionKeys.includes(BRAND_COLOUR_BALANCE_PERMISSION)) {
    throw new AppError('FORBIDDEN', 'The role does not grant this permission.', {
      permission: BRAND_COLOUR_BALANCE_PERMISSION,
    });
  }
  const notFound = () => new AppError('NOT_FOUND', 'That item no longer exists.');
  if (!brandInScope(input.brandScope, input.brandId)) throw notFound();

  const parsed = colourBalanceSchema.safeParse(input.colourBalance);
  if (!parsed.success) {
    throw new AppError(
      'VALIDATION_FAILED',
      'A colour balance is three whole multiples of 5 that add up to 100.',
    );
  }
  const value = parsed.data;

  const brand = await db.brand.findFirst({
    where: { id: input.brandId, workspaceId: input.workspaceId, deletedAt: null },
    select: { id: true, colourBalance: true },
  });
  if (!brand) throw notFound();

  const before = colourBalanceOf(brand.colourBalance);
  if (before && sameColourBalance(before, value)) return { outcome: 'unchanged', value };

  await db.brand.update({
    where: { id: brand.id },
    data: { colourBalance: { main: value.main, second: value.second, accent: value.accent } },
  });
  await writeAuditEvent(db, input.workspaceId, {
    action: 'brand.colour_balance_updated',
    actorType: 'USER',
    actorId: input.actorUserId,
    resourceType: 'brand',
    resourceId: brand.id,
    brandId: brand.id,
    severity: 'NOTICE',
    before: { colourBalance: before },
    after: { colourBalance: value },
  });
  return { outcome: 'saved', value };
}
