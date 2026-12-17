import { formatCount, prefersReducedMotion } from './dom';
import type { ChangeBlock } from './render';

/** Room left above a change for a couple of context lines. */
const CONTEXT_GAP = 44;
/** How long a change stays highlighted after a jump. */
const FLASH_MS = 1400;
/** Highlighting a huge block costs more than it helps; the first rows are enough. */
const FLASH_ROW_LIMIT = 300;

export interface ChangeNavElements {
  group: HTMLElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  count: HTMLElement;
  /** The sticky result header that covers the top of the diff. */
  header: HTMLElement;
}

export interface ChangeNav {
  /** Use a new set of blocks after a render. Keeps the position in the page. */
  set(blocks: ChangeBlock[]): void;
  /** Jump to the next (1) or previous (-1) change. Returns false at either end. */
  step(direction: 1 | -1): boolean;
  readonly total: number;
}

/**
 * Previous and next change buttons with a "2 of 7" counter. The current
 * change follows the reader's scrolling as well as the buttons.
 */
export function createChangeNav(
  elements: ChangeNavElements,
  announce: (message: string) => void
): ChangeNav {
  const { group, prev, next, count, header } = elements;
  let blocks: ChangeBlock[] = [];
  let current = -1;
  let jumping = false;
  let flashed: HTMLElement[] = [];
  let flashTimer: number | undefined;
  let scrollFrame = 0;

  const top = (block: ChangeBlock) => block[0]!.getBoundingClientRect().top;
  const bottom = (block: ChangeBlock) =>
    block[block.length - 1]!.getBoundingClientRect().bottom;
  /** The sticky header covers everything above this line. */
  const visibleTop = () => Math.max(0, header.getBoundingClientRect().bottom);

  function isOnScreen(block: ChangeBlock): boolean {
    return bottom(block) > visibleTop() && top(block) < window.innerHeight;
  }

  /**
   * The first change on screen. With none on screen, the last change above
   * the viewport, or -1 when every change is still below it.
   */
  function indexAtScroll(): number {
    const line = visibleTop();
    // Binary search for the first block that ends below the header.
    let lo = 0;
    let hi = blocks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bottom(blocks[mid]!) > line) hi = mid;
      else lo = mid + 1;
    }
    const first = blocks[lo];
    if (first && top(first) < window.innerHeight) return lo;
    return lo - 1;
  }

  function update(): void {
    const total = blocks.length;
    group.hidden = total === 0;
    count.textContent =
      current < 0
        ? `${formatCount(total)} ${total === 1 ? 'change' : 'changes'}`
        : `${formatCount(current + 1)} of ${formatCount(total)}`;
    prev.setAttribute('aria-disabled', String(current <= 0));
    next.setAttribute('aria-disabled', String(current >= total - 1));
  }

  function clearFlash(): void {
    window.clearTimeout(flashTimer);
    for (const row of flashed) row.classList.remove('is-flash');
    flashed = [];
  }

  function flash(block: ChangeBlock): void {
    clearFlash();
    flashed = block.slice(0, FLASH_ROW_LIMIT);
    // Restart the animation when the same block is flashed twice in a row.
    void block[0]!.offsetWidth;
    for (const row of flashed) row.classList.add('is-flash');
    flashTimer = window.setTimeout(clearFlash, FLASH_MS);
  }

  function targetY(block: ChangeBlock): number {
    const offset = header.offsetHeight + CONTEXT_GAP;
    return Math.max(0, window.scrollY + top(block) - offset);
  }

  function scrollToBlock(block: ChangeBlock): void {
    jumping = true;
    const smooth = !prefersReducedMotion();
    window.scrollTo({
      top: targetY(block),
      behavior: smooth ? 'smooth' : 'auto'
    });

    // Rows outside the viewport may still carry estimated heights
    // (content-visibility), so settle on the exact spot once scrolling stops.
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      window.removeEventListener('scrollend', settle);
      const y = targetY(block);
      if (Math.abs(window.scrollY - y) > 2) window.scrollTo({ top: y });
      // Let the scroll events from that correction pass before syncing again.
      window.setTimeout(() => {
        jumping = false;
      }, 100);
    };
    if (smooth && 'onscrollend' in window) {
      window.addEventListener('scrollend', settle);
      window.setTimeout(settle, 1200);
    } else {
      window.setTimeout(settle, smooth ? 600 : 0);
    }
  }

  function onScroll(): void {
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (jumping || blocks.length === 0) return;
      const active = blocks[current];
      if (active && isOnScreen(active)) return;
      const index = indexAtScroll();
      if (index !== current) {
        current = index;
        update();
      }
    });
  }

  window.addEventListener('scroll', onScroll, { passive: true });

  return {
    set(list) {
      clearFlash();
      blocks = list;
      current = blocks.length > 0 ? indexAtScroll() : -1;
      update();
    },

    step(direction) {
      const target = current + direction;
      if (target < 0 || target >= blocks.length) return false;
      current = target;
      update();
      const block = blocks[target]!;
      scrollToBlock(block);
      flash(block);
      announce(`Change ${current + 1} of ${blocks.length}`);
      return true;
    },

    get total() {
      return blocks.length;
    }
  };
}
