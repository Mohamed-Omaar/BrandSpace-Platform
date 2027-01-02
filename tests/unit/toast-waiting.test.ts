import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TOAST_EVENT,
  showToast,
  takeWaitingToast,
  type ToastMessage,
} from '../../packages/ui/src/toast-bus';

/**
 * A TOAST RAISED BEFORE ITS HOST LISTENS waits for it. The host hydrates after
 * the page, and later still while a server action runs; in the browser this is
 * `tests/e2e/my-space-today.spec.ts` ("while another month loads").
 */
const toast = (message: string): ToastMessage => ({ tone: 'success', message });

let page: EventTarget & { location: { pathname: string; search: string } };

beforeEach(() => {
  page = Object.assign(new EventTarget(), { location: { pathname: '/en/my-space', search: '' } });
  vi.stubGlobal('window', page);
  takeWaitingToast();
});
afterEach(() => vi.unstubAllGlobals());

describe('a toast with no host yet', () => {
  it('waits, and is taken once', () => {
    showToast(toast('Done'));
    expect(takeWaitingToast()).toEqual(toast('Done'));
    expect(takeWaitingToast()).toBeNull();
  });

  it('is replaced by a newer one, as a shown toast is', () => {
    showToast(toast('First'));
    showToast(toast('Second'));
    expect(takeWaitingToast()).toEqual(toast('Second'));
  });

  it('is dropped once the reader has left its page', () => {
    showToast(toast('Done'));
    page.location.pathname = '/en/calendar';
    expect(takeWaitingToast()).toBeNull();
  });

  it('does not wait when a host took it', () => {
    const shown: string[] = [];
    page.addEventListener(TOAST_EVENT, (event) => {
      event.preventDefault();
      shown.push((event as CustomEvent<ToastMessage>).detail.message);
    });
    showToast(toast('Done'));
    expect(shown).toEqual(['Done']);
    expect(takeWaitingToast()).toBeNull();
  });
});
