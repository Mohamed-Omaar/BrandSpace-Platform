/** MY SPACE (D-629) — what a project's link may be. Pure, and used on both sides. */

export const WEB_ADDRESS_MAX = 2048;

function parsed(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

/** "example.com" of an address, for a link with no name of its own. */
export const webHost = (address: string): string => parsed(address)?.host ?? address;

/**
 * A web address as it will be stored, or null when it is not one.
 * "example.com" is taken as https. Every other scheme is refused, and so is an
 * address with a user name or a password in it.
 */
export function webAddress(value: unknown): string | null {
  const typed = typeof value === 'string' ? value.trim() : '';
  const bare = /^[^\s/?#:@]+\.[^\s/?#:@]+(:\d+)?([/?#]|$)/.test(typed);
  const full = /^https?:\/\//i.test(typed) ? typed : bare ? `https://${typed}` : '';
  const url = parsed(full);
  if (!url) return null;
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  const plain = url.username === '' && url.password === '';
  return web && plain && url.href.length <= WEB_ADDRESS_MAX ? url.href : null;
}
