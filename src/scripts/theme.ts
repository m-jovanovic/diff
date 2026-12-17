/**
 * Theme switch: light, dark, or follow the system. The choice is saved in
 * localStorage and applied as data-theme on the root element, which flips
 * color-scheme and with it every light-dark() token. public/theme.js applies
 * the saved choice before first paint; this module handles changes.
 */

import { prefersReducedMotion } from './dom';

export type ThemeChoice = 'light' | 'dark' | 'system';

export const THEME_KEY = 'diff:theme';

const THEME_COLORS = { light: '#f6f7f9', dark: '#030712' } as const;

export function parseTheme(value: string | null | undefined): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system';
}

function readTheme(): ThemeChoice {
  try {
    return parseTheme(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system';
  }
}

function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    // Storage can be blocked. The choice still holds for this page.
  }
}

/** Keep the browser UI color in step with the page. */
function syncThemeColor(choice: ThemeChoice): void {
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]'
  )) {
    const own = meta.media.includes('dark') ? 'dark' : 'light';
    meta.content = THEME_COLORS[choice === 'system' ? own : choice];
  }
}

function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  syncThemeColor(choice);
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '[data-theme-option]'
  )) {
    button.setAttribute(
      'aria-pressed',
      String(button.dataset.themeOption === choice)
    );
  }
}

/** Crossfade the switch where the browser supports view transitions. */
function applyWithTransition(choice: ThemeChoice): void {
  if (!document.startViewTransition || prefersReducedMotion()) {
    applyTheme(choice);
    return;
  }
  document.startViewTransition(() => applyTheme(choice));
}

export function setupThemeSwitch(): void {
  applyTheme(readTheme());

  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '[data-theme-option]'
  )) {
    button.addEventListener('click', () => {
      const choice = parseTheme(button.dataset.themeOption);
      saveTheme(choice);
      applyWithTransition(choice);
    });
  }

  // Follow a change made in another tab.
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_KEY || event.key === null) applyTheme(readTheme());
  });
}
