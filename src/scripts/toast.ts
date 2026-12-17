import { byId } from './dom';

export interface ToastOptions {
  tone?: 'success' | 'warning';
  action?: { label: string; run: () => void };
  duration?: number;
}

/** After a pause ends, leave at least this long to read or reach the toast. */
const MIN_RESUME_MS = 2000;

let hideTimer: number | undefined;
let leaveTimer: number | undefined;
/** When the running hide timer fires, or null while it is paused. */
let hideAt: number | null = null;
/** Time left on the hide timer while it is paused. */
let remaining = 0;
let paused = false;
let wired = false;

function startTimer(ms: number): void {
  window.clearTimeout(hideTimer);
  hideAt = Date.now() + ms;
  hideTimer = window.setTimeout(hideToast, ms);
}

/** Hold the toast while the pointer is over it or focus is inside it. */
function wirePause(toast: HTMLElement): void {
  if (wired) return;
  wired = true;
  const pause = () => {
    if (paused || toast.hidden) return;
    paused = true;
    window.clearTimeout(hideTimer);
    remaining = hideAt === null ? 0 : Math.max(0, hideAt - Date.now());
    hideAt = null;
  };
  const resume = () => {
    if (!paused) return;
    if (toast.matches(':hover') || toast.contains(document.activeElement)) {
      return;
    }
    paused = false;
    if (!toast.hidden) startTimer(Math.max(remaining, MIN_RESUME_MS));
  };
  toast.addEventListener('pointerenter', pause);
  toast.addEventListener('focusin', pause);
  toast.addEventListener('pointerleave', resume);
  // Focus moves after focusout fires, so check where it landed a tick later.
  toast.addEventListener('focusout', () => window.setTimeout(resume, 0));
}

/** Show a short message at the bottom of the screen. One toast at a time. */
export function showToast(message: string, options: ToastOptions = {}): void {
  const toast = byId('toast');
  const text = byId('toast-text');
  const action = byId<HTMLButtonElement>('toast-action');
  const { tone = 'success', duration = options.action ? 10_000 : 2800 } =
    options;
  wirePause(toast);

  window.clearTimeout(hideTimer);
  window.clearTimeout(leaveTimer);

  toast.dataset.tone = tone;
  toast.classList.remove('is-leaving');
  text.textContent = message;

  if (options.action) {
    const { label, run } = options.action;
    action.textContent = label;
    action.hidden = false;
    action.onclick = () => {
      run();
      hideToast();
    };
  } else {
    action.hidden = true;
    action.onclick = null;
  }

  // Restart the entrance animation when a toast replaces another.
  toast.hidden = true;
  void toast.offsetWidth;
  toast.hidden = false;

  if (paused) {
    // The pointer or focus is already on the toast: wait until it leaves.
    remaining = duration;
    hideAt = null;
  } else {
    startTimer(duration);
  }
}

export function hideToast(): void {
  const toast = byId('toast');
  if (toast.hidden) return;
  window.clearTimeout(hideTimer);
  hideAt = null;
  paused = false;
  toast.classList.add('is-leaving');
  leaveTimer = window.setTimeout(() => {
    toast.hidden = true;
    toast.classList.remove('is-leaving');
  }, 170);
}
