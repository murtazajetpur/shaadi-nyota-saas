import { useEffect, useMemo, useState } from 'react';
import InviteExperience from './InviteExperience';
import PublicGrowthTracking from './PublicGrowthTracking';
import { sampleWeddingData, type WeddingGuest } from '../data/sampleWeddingData';
import { getTemplateCreationDefaults } from '../lib/weddingOnboarding';
import { setupQuery, validSetupPlan } from '../lib/setupPlan';
import { trackGrowth } from '../lib/growthTracking';
import { catalogueDemo } from '../lib/publicGrowthPages';

const dates = ['2028-02-02', '2028-02-03', '2028-02-03', '2028-02-04', '2028-02-04'];
const times = ['10:30', '11:00', '18:30', '11:00', '19:00'];
// Fictional catalogue content. No Supabase invitation keys or contact details.
const sampleEvents = sampleWeddingData.events.slice(0, 5).map((event, index) => ({
  ...event, id: 'sample-event-' + index, date: dates[index], startTime: times[index],
  eventTimeZone: 'Asia/Kolkata', eventShowCalendar: false, city: 'Jaipur', mapsUrl: '', venueName: 'Example venue',
  calendarTitle: event.eventName, calendarDescription: 'Fictional catalogue example.',
}));

export default function CatalogueDemo({ path, demo }: { path: string; demo: NonNullable<ReturnType<typeof catalogueDemo>> }) {
  const title = demo.name + ' Demo | Shaadi Nyota';
  const plan = validSetupPlan(new URLSearchParams(location.search).get('plan'));
  const href = '/create-wedding' + setupQuery(plan, demo.theme);
  const [mehta, setMehta] = useState(false);
  const [consentSlot, setConsentSlot] = useState<HTMLDivElement | null>(null);
  const guest: WeddingGuest = useMemo(() => {
    const events = mehta ? sampleEvents.slice(3) : sampleEvents;
    const seats = mehta ? 3 : 4;
    return { id: mehta ? 'mehta-example' : 'sharma-example', inviteCode: '', guestName: mehta ? 'Mehta family' : 'Sharma family',
      phone: '', category: 'Example family', invitedCount: seats, invitedEventIds: events.map(event => event.id),
      invitedEventCounts: Object.fromEntries(events.map(event => [event.id, seats])) };
  }, [mehta]);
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
      closing: { ...sampleWeddingData.closing, coupleDisplayName: 'Mira & Arjun', carouselImages: defaults.closingImages,
        closingLine: 'Thank you', message: 'We look forward to celebrating together.' },
    };
  }, [demo.theme, title]);
  useEffect(() => { document.title = title; }, [title]);
  return (
    <>
      <InviteExperience data={data} guest={guest} visibleEvents={mehta ? sampleEvents.slice(3) : sampleEvents}
        personalizedInviteMode previewOnlyRsvp forceEventsVisible demoPreviewMode
        onDemoReveal={() => trackGrowth('demo_reveal', { style: demo.theme })}
        demoActions={(
          <section className="growth-demo-actions" aria-label="Compare two family invites">
            <h2>Compare two family invites</h2>
            <p>Pro lets each family see and reply to its own wedding events.</p>
            <button type="button" aria-pressed={!mehta} onClick={() => setMehta(false)}>Sharma family · 4 guests</button>
            <button type="button" aria-pressed={mehta} onClick={() => setMehta(true)}>Mehta family · 3 guests</button>
            <p aria-live="polite">{mehta ? 'Mehta family sees Wedding and Reception.' : 'Sharma family sees all five events, including Sangeet.'}</p>
            <a href="/#openings">Back to styles</a>
            <a href={href} data-placement="demo_reveal">Use this style</a>
            <div ref={setConsentSlot} />
          </section>
        )}
        demoClosing={(
          <section className="growth-demo-actions" aria-label="Start with this style">
            <a href="/#openings">Back to styles</a>
            <a href={href} data-placement="demo_closing">Use this style</a>
          </section>
        )} />
      <PublicGrowthTracking path={path} title={title} category="demo" target={consentSlot} />
    </>
  );
}
