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

export const eventGuidePath = '/guides/invite-different-families-to-wedding-events';
export const rsvpGuidePath = '/guides/track-wedding-rsvp-by-event';
export const guidePages = [
  { path: eventGuidePath, heading: 'Can I invite different families to different wedding functions?',
    title: 'Invite Different Families to Wedding Events | Shaadi Nyota',
    description: 'Assign functions to each household, check personalised links and compare two fictional family schedules before sharing on WhatsApp.' },
  { path: rsvpGuidePath, heading: 'How do we count wedding and reception guests separately?',
    title: 'Track Wedding RSVPs by Event | Shaadi Nyota',
    description: 'Count invited seats, confirmed guests and pending replies for each wedding function with a practical example.' },
];

export function guidePage(path: string) { return guidePages.find(page => page.path === path); }

export function catalogueDemo(path: string) {
  return Object.hasOwn(catalogueDemos, path) ? catalogueDemos[path as keyof typeof catalogueDemos] : undefined;
}

export function cleanPublicPath(path: string) {
  return path.replace(/\/+$/, '') || '/';
}
