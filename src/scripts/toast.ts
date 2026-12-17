import { byId } from './dom';

export interface ToastOptions {
  tone?: 'success' | 'warning';
  action?: { label: string; run: () => void };
  duration?: number;
}

let hideTimer: number | undefined;
let leaveTimer: number | undefined;

/** Show a short message at the bottom of the screen. One toast at a time. */
export function showToast(message: string, options: ToastOptions = {}): void {
  const toast = byId('toast');
  const text = byId('toast-text');
  const action = byId<HTMLButtonElement>('toast-action');
  const { tone = 'success', duration = options.action ? 6000 : 2800 } = options;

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

  hideTimer = window.setTimeout(hideToast, duration);
}

export function hideToast(): void {
  const toast = byId('toast');
  if (toast.hidden) return;
  window.clearTimeout(hideTimer);
  toast.classList.add('is-leaving');
  leaveTimer = window.setTimeout(() => {
    toast.hidden = true;
    toast.classList.remove('is-leaving');
  }, 170);
}
