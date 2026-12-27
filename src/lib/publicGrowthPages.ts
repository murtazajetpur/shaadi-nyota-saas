export const siteOrigin = 'https://www.shaadinyota.com';
export const publicPreviewImage = siteOrigin + '/assets/brand/shaadi-nyota-logo.png';
export const homeMetadata = {
  title: 'Indian Wedding Websites & Event-wise RSVP | Shaadi Nyota',
  description: 'Create a wedding website for your Indian celebration. With Pro, share a personalised schedule with each family and collect RSVPs for each function.',
};

export const catalogueDemos = {
  '/templates/classic-envelope': { theme: 'envelope-opening', name: 'Classic Envelope' },
  '/templates/scroll-opening': { theme: 'scroll-opening', name: 'Scroll Opening' },
  '/templates/palace-door-opening': { theme: 'palace-door-opening', name: 'Palace Door Opening' },
} as const;

export function catalogueDemo(path: string) {
  return Object.hasOwn(catalogueDemos, path) ? catalogueDemos[path as keyof typeof catalogueDemos] : undefined;
}

export function cleanPublicPath(path: string) {
  return path.replace(/\/+$/, '') || '/';
}
