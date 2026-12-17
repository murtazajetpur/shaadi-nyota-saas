const key = 'shaadi-nyota-setup-plan';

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
