import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import { cleanPublicPath, guidePage } from './lib/publicGrowthPages';
import PublicMarketing from './components/PublicMarketing';

const path = cleanPublicPath(window.location.pathname);
const root = document.getElementById('root')!;

const callback = new URLSearchParams(window.location.hash.slice(1));
const query = new URLSearchParams(window.location.search);
if (path === '/' && (query.has('code') || callback.has('access_token'))) {
  // Some Supabase configurations return confirmation links to the site root.
  // Hand the response to a private document before loading any public tracking.
  window.location.replace((callback.get('type') === 'recovery' ? '/reset-password' : '/create-wedding') + window.location.search + window.location.hash);
} else if (path === '/' || guidePage(path)) {
  const page = <StrictMode><PublicMarketing path={path} /></StrictMode>;
  if (root.hasChildNodes()) hydrateRoot(root, page);
  else createRoot(root).render(page);
} else {
  // Vite's development fallback also serves index.html for the application URLs.
  void import('./main');
}
