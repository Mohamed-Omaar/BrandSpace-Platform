import 'server-only';
import { createHmac } from 'node:crypto';

/**
 * MY SPACE (D-629) — THE KEY THAT SIGNS AN UNDO.
 *
 * Derived from the session secret with its own label, as the download grant's
 * is (`assets-context.ts`): no second deployment secret, and neither signature
 * can stand for the other. It fails closed, with no default.
 */
const LABEL = 'brandspace:my-space-undo:v1';

let derived: string | null = null;

export function personalUndoKey(): string {
  if (derived) return derived;
  const secret = process.env['CUSTOMER_SESSION_SECRET'];
  if (!secret || secret.trim() === '') {
    throw new Error('CUSTOMER_SESSION_SECRET is not set, and undoing a delete requires it.');
  }
  derived = createHmac('sha256', secret).update(LABEL).digest('hex');
  return derived;
}
