import { AppError } from '@brandspace/shared';
import type { TenantScopedClient } from '@brandspace/database';
import type { Clock } from '@brandspace/shared';

/** MY SPACE (D-628, D-629) — reading what a person typed, the same way everywhere. */

export interface PersonalSpaceOptions {
  /** From `withWorkspacePerson(workspaceId, ownerUserId, …)`. */
  readonly db: TenantScopedClient;
  readonly workspaceId: string;
  /** The signed-in person — never a value from the request. */
  readonly ownerUserId: string;
  readonly clock?: Clock;
}

export const invalid = (field: string) => new AppError('VALIDATION_FAILED', `Invalid ${field}.`);
/** One answer for "not yours" and "does not exist". */
export const missing = () => new AppError('NOT_FOUND', 'Item not found.');

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (value: unknown): value is string =>
  typeof value === 'string' && ID.test(value);

export const none = (value: unknown): boolean =>
  value === null || value === undefined || value === '';

/** `YYYY-MM-DD` as the UTC midnight a DATE column holds, or null if no such day. */
export function dayOf(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const day = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || dayText(day) !== value ? null : day;
}

export const dayText = (day: Date): string => day.toISOString().slice(0, 10);

/** Trimmed text with at least one visible character. */
export function nameOf(value: unknown, max: number, field: string): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/\S/.test(text) || text.length > max) throw invalid(field);
  return text;
}

/** Trimmed text that may be empty. */
export function textOf(value: unknown, max: number, field: string): string {
  const text = none(value) ? '' : typeof value === 'string' ? value.trim() : null;
  if (text === null || text.length > max) throw invalid(field);
  return text;
}
