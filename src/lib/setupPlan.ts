const key = 'shaadi-nyota-setup-plan';
const themeKey = 'shaadi-nyota-setup-theme';

export type SetupPlan = 'basic' | 'rsvp';
export type SetupTheme = 'envelope-opening' | 'scroll-opening' | 'palace-door-opening';

export function validSetupPlan(value: unknown): SetupPlan | null {
  return value === 'basic' || value === 'rsvp' ? value : null;
}

export function validSetupTheme(value: unknown): SetupTheme | null {
  return value === 'envelope-opening' || value === 'scroll-opening' || value === 'palace-door-opening' ? value : null;
}

export function readSetupPlan() {
  try { return window.localStorage.getItem(key); }
  catch { return null; }
}

export function rememberSetupPlan(plan: 'basic' | 'rsvp' | null) {
  try {
    if (plan) window.localStorage.setItem(key, plan);
    else window.localStorage.removeItem(key);
  } catch { /* The plan remains available in the current URL. */ }
}

export function readSetupTheme() {
  try { return validSetupTheme(window.localStorage.getItem(themeKey)); }
  catch { return null; }
}

export function rememberSetupTheme(theme: SetupTheme | null) {
  try {
    if (theme) window.localStorage.setItem(themeKey, theme);
    else window.localStorage.removeItem(themeKey);
  } catch { /* The current URL and account metadata also preserve the selection. */ }
}

export function setupQuery(plan: SetupPlan | null, theme: SetupTheme | null) {
  const query = new URLSearchParams();
  if (plan) query.set('plan', plan);
  if (theme) query.set('theme', theme);
  return query.size ? '?' + query.toString() : '';
}
