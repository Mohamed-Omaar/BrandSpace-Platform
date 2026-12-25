/**
 * Keep the page moving while something is held near its top or bottom edge.
 * Returns how to stop. `at` answers the pointer's height in the window.
 */
export function edgeScroll(from: HTMLElement, at: () => number): () => void {
  const EDGE = 70;
  let scroller: Element = document.scrollingElement ?? document.documentElement;
  for (let node = from.parentElement; node; node = node.parentElement) {
    const scrolls = /auto|scroll/.test(getComputedStyle(node).overflowY);
    if (scrolls && node.scrollHeight > node.clientHeight) {
      scroller = node;
      break;
    }
  }
  let frame = 0;
  const step = () => {
    const y = at();
    const past = y < EDGE ? y - EDGE : Math.max(0, y - (window.innerHeight - EDGE));
    if (past !== 0) scroller.scrollTop += past / 6;
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}
