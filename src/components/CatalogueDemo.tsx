import { useEffect, useMemo } from 'react';
import InviteExperience from './InviteExperience';
import PublicGrowthTracking from './PublicGrowthTracking';
import { trackGrowth } from '../lib/growthTracking';
import './CatalogueDemo.css';
import { sampleWeddingData, type WeddingGuest } from '../data/sampleWeddingData';
import { assetRegistry } from '../data/assetRegistry';
import { getTemplateCreationDefaults } from '../lib/weddingOnboarding';
import { setupQuery, validSetupPlan } from '../lib/setupPlan';
import { catalogueDemo } from '../lib/publicGrowthPages';

const dates = ['2028-02-02', '2028-02-03', '2028-02-03', '2028-02-04', '2028-02-04'];
const times = ['10:30', '11:00', '18:30', '11:00', '19:00'];
const visualKeys = [
  'event-haldi-premium-02',
  'event-mehendi-premium-01',
  'event-sangeet-premium-12',
  'event-wedding-premium-01',
  'event-reception-premium-18',
];
// Fictional catalogue content. No Supabase invitation keys or contact details.
const sampleEvents = sampleWeddingData.events.slice(0, 5).map((event, index) => ({
  ...event,
  eventVisualKey: visualKeys[index],
  eventTextPosition: 'top' as const,
  eventTextStyle: 'dark' as const,
  id: 'sample-event-' + index, date: dates[index], startTime: times[index],
  eventTimeZone: 'Asia/Kolkata',
  eventShowCalendar: true,
  city: 'Jaipur',
  mapsUrl: 'https://www.google.com/maps/search/?api=1&query=Jaipur%2C+Rajasthan',
  venueName: 'Example venue (demo)',
  calendarTitle: 'Demo: ' + event.eventName,
  calendarDescription: 'Fictional event for the Shaadi Nyota demo.',
}));

const closingPhotos = assetRegistry.sections.closingGallery.presetPhotos
  .filter(photo => photo.id.startsWith('closing-photo-classic-'))
  .slice(0, 3)
  .map(photo => photo.src);

const guest: WeddingGuest = {
  id: 'sharma-example',
  inviteCode: '',
  guestName: 'Sharma family',
  phone: '',
  category: 'Example family',
  invitedCount: 4,
  invitedEventIds: sampleEvents.map(event => event.id),
  invitedEventCounts: Object.fromEntries(sampleEvents.map(event => [event.id, 4])),
};

export default function CatalogueDemo({ path, demo }: { path: string; demo: NonNullable<ReturnType<typeof catalogueDemo>> }) {
  const title = demo.name + ' Demo | Shaadi Nyota';
  const plan = validSetupPlan(new URLSearchParams(location.search).get('plan'));
  const href = '/create-wedding' + setupQuery(plan, demo.theme);
  const data = useMemo(() => {
    const defaults = getTemplateCreationDefaults(demo.theme);
    return {
      ...sampleWeddingData,
      wedding: { ...sampleWeddingData.wedding, slug: 'catalogue-example', themeKey: demo.theme, packageType: 'rsvp' as const, pageTitle: title },
      hero: defaults.hero, music: defaults.music,
      couple: { ...sampleWeddingData.couple, brideName: 'Mira', groomName: 'Arjun', displayName: 'Mira & Arjun',
        introLine: 'An invitation to our wedding', blessingLine: '', storyTitle: 'Our story',
        storyText: 'We met at a family dinner and spent the evening talking about where we wanted to travel. Now we get to celebrate the next chapter with the people who brought us together.',
        backgroundImageSrc: defaults.storyImageSrc, imageAlt: defaults.storyImageAlt },
      events: sampleEvents,
      rsvp: { ...sampleWeddingData.rsvp, enabled: true, title: 'Try RSVP · Pro demo', subtitle: 'Try replying as an example family. Nothing is saved or sent.', guests: [] },
      closing: { ...sampleWeddingData.closing, includePhotos: true, coupleDisplayName: 'Mira & Arjun', carouselImages: closingPhotos,
        closingLine: 'Thank you', message: 'We look forward to celebrating together.' },
    };
  }, [demo.theme, title]);
  useEffect(() => { document.title = title; }, [title]);
  return (
    <>
    <InviteExperience data={data} guest={guest} visibleEvents={sampleEvents}
      personalizedInviteMode previewOnlyRsvp forceEventsVisible demoPreviewMode
      onDemoReveal={() => trackGrowth('demo_reveal', { style: demo.theme })}
      demoActions={(
        <nav className="growth-demo-actions" aria-label="Invitation style">
          <a className="growth-demo-back" href="/#openings">Back to styles</a>
          <a className="growth-demo-use" href={href} data-placement="demo_reveal">Use this style</a>
        </nav>
      )} />
      <PublicGrowthTracking path={path} title={title} category="demo" />
    </>
  );
}
