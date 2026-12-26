'use client';

import { useState, useSyncExternalStore } from 'react';

/**
 * D-496 (Brand Brain 1, Strategy 1) — THE PROTOTYPE'S FIRST-VISIT HINT CARD
 * (`Main.dc.html` L759 and L977): a lavender note with 💡, one sentence and ×.
 *
 * DISMISSED IN THIS BROWSER (owner decision, D-496): × stores the key in
 * `localStorage`, as the prototype's `hintSeen` does. Nothing is stored on the
 * server and nothing is shared between people. A browser that refuses storage
 * simply shows the hint again next time.
 *
 * IN THE PAGE FROM THE FIRST PAINT (B2: nothing jumps while a page fills in).
 * It used to appear once the page's code had arrived, and pushed everything
 * below it down on a slow phone. The server cannot know what this browser
 * stored, so it sends the card with a small script right behind it that takes
 * the card out before it is painted when it was already closed. Both leave the
 * page when React takes over.
 */

const noSubscription = () => () => undefined;

function alreadyClosed(storageKey: string): boolean {
  try {
    return window.localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

export function FirstVisitHint({
  storageKey,
  text,
  closeLabel,
  testId,
  nonce,
}: {
  readonly storageKey: string;
  readonly text: string;
  readonly closeLabel: string;
  readonly testId: string;
  /** This request's script nonce (the `x-nonce` header set by the proxy). */
  readonly nonce: string | undefined;
}) {
  const [closedNow, setClosedNow] = useState(false);
  const state = useSyncExternalStore(
    noSubscription,
    () => (alreadyClosed(storageKey) ? 'closed' : 'open'),
    () => 'server',
  );
  if (closedNow || state === 'closed') return null;
  return (
    <>
      <div role="note" className="bsp-hint-card" data-testid={testId} suppressHydrationWarning>
        <span aria-hidden="true">💡</span>
        <span className="bsp-hint-card-t">{text}</span>
        <button
          type="button"
          className="bsp-hint-card-x"
          aria-label={closeLabel}
          data-testid={`${testId}-close`}
          onClick={() => {
            setClosedNow(true);
            try {
              window.localStorage.setItem(storageKey, '1');
            } catch {
              // Storage refused: hidden for this visit only.
            }
          }}
        >
          ×
        </button>
      </div>
      {state === 'server' ? (
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem(${JSON.stringify(storageKey)})==='1')document.currentScript.previousElementSibling.style.display='none'}catch(e){}`,
          }}
        />
      ) : null}
    </>
  );
}
