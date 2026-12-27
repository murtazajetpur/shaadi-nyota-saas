const key = 'shaadi-nyota-setup-plan';
const themeKey = 'shaadi-nyota-setup-theme';
const setupLifetime = 7 * 86400000;

function readChoice(key: string) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return value?.until > Date.now() ? value.choice : null;
  } catch { return null; }
}

function rememberChoice(key: string, choice: string | null) {
  try {
    if (choice) window.localStorage.setItem(key, JSON.stringify({ choice, until: Date.now() + setupLifetime }));
    else window.localStorage.removeItem(key);
  } catch { /* The URL and account metadata still carry valid choices. */ }
}

export type SetupPlan = 'basic' | 'rsvp';
export type SetupTheme = 'envelope-opening' | 'scroll-opening' | 'palace-door-opening';

export function validSetupPlan(value: unknown): SetupPlan | null {
  return value === 'basic' || value === 'rsvp' ? value : null;
}

export function validSetupTheme(value: unknown): SetupTheme | null {
  return value === 'envelope-opening' || value === 'scroll-opening' || value === 'palace-door-opening' ? value : null;
}

export function readSetupPlan() {
  return validSetupPlan(readChoice(key));
}

export function rememberSetupPlan(plan: 'basic' | 'rsvp' | null) {
  rememberChoice(key, plan);
}

export function readSetupTheme() {
  return validSetupTheme(readChoice(themeKey));
}

export function rememberSetupTheme(theme: SetupTheme | null) {
  rememberChoice(themeKey, theme);
}

export function setupQuery(plan: SetupPlan | null, theme: SetupTheme | null) {
  const query = new URLSearchParams();
  if (plan) query.set('plan', plan);
  if (theme) query.set('theme', theme);
  return query.size ? '?' + query.toString() : '';
}
