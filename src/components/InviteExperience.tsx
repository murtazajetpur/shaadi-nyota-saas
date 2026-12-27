import './WeddingTypographyFonts.css';
import { useState, useCallback, useEffect, useRef, type ReactNode } from 'react';
import Hero from './Hero';
import Section2 from './Section2';
import AudioPlayer from './AudioPlayer';
import DemoWatermarkOverlay from './DemoWatermarkOverlay';
import { type SampleWeddingData, type WeddingEvent, type WeddingGuest } from '../data/sampleWeddingData';
import { getWeddingSectionConfig, type WeddingSectionConfig } from '../data/sectionConfig';
import WeddingSectionRenderer from './WeddingSectionRenderer';
import type { PublicOpenInvitation } from '../lib/supabaseWeddingData';
import { getOptimizedAssetPath, resolveAssetPath } from '../data/assetRegistry';

interface InviteExperienceProps {
  data: SampleWeddingData;
  weddingId?: string;
  embedded?: boolean;
  guest?: WeddingGuest;
  visibleEvents?: WeddingEvent[];
  personalizedInviteMode?: boolean;
  requirePersonalizedInvite?: boolean;
  enableResponsiveOpeningVideo?: boolean;
  previewMode?: boolean;
  previewOnlyRsvp?: boolean;
  previewScrollFrame?: boolean;
  forceSectionsVisible?: boolean;
  forceEventsVisible?: boolean;
  demoPreviewMode?: boolean;
  openInvitation?: PublicOpenInvitation;
  demoActions?: ReactNode;
  onDemoReveal?: () => void;
}

interface ClassicInviteExperienceProps extends InviteExperienceProps {
  eventsToShow: WeddingEvent[];
  sectionConfig: WeddingSectionConfig[];
}

function ClassicInviteExperience({
  data,
  weddingId,
  embedded = false,
  guest,
  personalizedInviteMode = false,
  enableResponsiveOpeningVideo = true,
  previewMode = false,
  previewOnlyRsvp = false,
  previewScrollFrame = false,
  forceSectionsVisible = false,
  demoPreviewMode = false,
  demoActions,
  onDemoReveal,
  openInvitation,
  eventsToShow,
  sectionConfig,
  requirePersonalizedInvite = false,
}: ClassicInviteExperienceProps) {
  const [heroDone, setHeroDone] = useState(false);
  const [heroStarted, setHeroStarted] = useState(false);
  const [skipRevealProgress, setSkipRevealProgress] = useState(0);
  const [skipRevealBridgeVisible, setSkipRevealBridgeVisible] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const audioElementId = 'invite-audio-' + data.wedding.slug.replace(/[^a-zA-Z0-9_-]/g, '-');
  const resolvedAudioSrc = resolveAssetPath(data.music.audioSrc);
  const contentReady = previewMode || forceSectionsVisible || heroDone;
  const canViewPrivateDetails = !requirePersonalizedInvite;
  const hasEvents = canViewPrivateDetails && eventsToShow.length > 0 && sectionConfig.some((section) => section.type === 'events' && section.enabled);
  const hasGuestRsvp = canViewPrivateDetails && (personalizedInviteMode || Boolean(openInvitation)) && sectionConfig.some((section) => section.type === 'rsvp' && section.enabled);
  const sectionsMounted = previewMode || forceSectionsVisible || (!data.hero.skipRevealImage && heroStarted) || heroDone;

  const handleSkipRevealProgress = useCallback((progress: number) => {
    setSkipRevealProgress(progress);
    if (progress > 0) setSkipRevealBridgeVisible(true);
  }, []);

  const handleHeroComplete = useCallback(() => {
    setSkipRevealProgress(1);
    if (data.hero.skipRevealImage) {
      setSkipRevealBridgeVisible(true);
      window.setTimeout(() => {
        setSkipRevealBridgeVisible(false);
      }, 520);
    }
    setHeroDone(true);
  }, [data.hero.skipRevealImage]);
  const demoRevealSent = useRef(false);
  useEffect(() => {
    if (heroDone && !demoRevealSent.current && onDemoReveal) {
      demoRevealSent.current = true;
      onDemoReveal();
    }
  }, [heroDone, onDemoReveal]);

  useEffect(() => {
    if (!heroStarted) return;

    const preloadImage = (src?: string) => {
      const resolvedSrc = getOptimizedAssetPath(src ?? '');
      if (!resolvedSrc) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = resolvedSrc;
    };

    const imageSources = new Set<string>();
    if (!data.hero.skipRevealImage) imageSources.add(data.hero.revealImageSrc);
    imageSources.add(data.hero.posterSrc);
    imageSources.add(data.couple.backgroundImageSrc);

    imageSources.forEach(preloadImage);
  }, [heroStarted, data.hero.skipRevealImage, data.hero.revealImageSrc, data.hero.posterSrc, data.couple.backgroundImageSrc]);

  const inviteCanvas = (
    <div ref={canvasRef} className={`phone-canvas ${!contentReady ? 'no-scroll' : 'ready-to-snap'} ${previewMode || previewScrollFrame ? 'preview-mode' : ''}`}>      {resolvedAudioSrc && (
        <AudioPlayer
          triggerPlay={heroStarted || heroDone}
          audioSrc={resolvedAudioSrc}
          title={data.music.title}
          audioElementId={audioElementId}
          showControl={heroStarted || heroDone}
        />
      )}

      {!(data.hero.skipRevealImage && heroDone) && (
        <Hero
          hero={data.hero}
          audioSrc={resolvedAudioSrc}
          onHeroStart={() => setHeroStarted(true)}
          onGaneshaReveal={() => undefined}
          onHeroComplete={handleHeroComplete}
          onSkipRevealProgress={handleSkipRevealProgress}
          audioElementId={audioElementId}
          enableResponsiveVideo={enableResponsiveOpeningVideo}
          showScrollPrompt={heroDone && !data.hero.skipRevealImage}
          previewMode={previewMode}
        />
      )}

      {heroStarted && data.hero.skipRevealImage && skipRevealBridgeVisible && (
        <div className={`skip-reveal-story-fade ${heroDone ? 'is-settling' : ''}`} style={{ opacity: heroDone ? 1 : skipRevealProgress }} aria-hidden="true">
          <Section2 couple={data.couple} />
        </div>
      )}

      {contentReady && (requirePersonalizedInvite ? (
        <p className="invite-quick-guidance">Open the personalized link you received to view your events and RSVP.</p>
      ) : (hasEvents || hasGuestRsvp) && (
        <nav className="invite-quick-actions" aria-label="Invitation shortcuts">
          {hasEvents && <a href="#invited-events">View events</a>}
          {hasGuestRsvp && <a href="#invitation-rsvp">{demoActions ? 'Try RSVP · Pro demo' : 'RSVP'}</a>}
        </nav>
      ))}

      {sectionsMounted && (
        <WeddingSectionRenderer
          data={data}
          sections={sectionConfig}
          events={eventsToShow}
          weddingId={weddingId}
          guest={guest}
          personalizedInviteMode={personalizedInviteMode}
          hidePublicRsvpPrompt={requirePersonalizedInvite}
          showStoryScrollPrompt={heroDone && data.hero.skipRevealImage}
          openInvitation={openInvitation}
          previewOnlyRsvp={previewOnlyRsvp}
        />
      )}
    </div>
  );

  if (embedded) {
    return (
      <>
        {inviteCanvas}
        {demoPreviewMode && <DemoWatermarkOverlay topCorner={Boolean(demoActions)} />}
      </>
    );
  }

  return (
    <>
      <div className="desktop-bg-blur" />
      <div className="desktop-vignette" />
      <div className={heroDone && demoActions ? 'app-container catalogue-demo-frame' : 'app-container'}>
        {inviteCanvas}
        {heroDone && demoActions}
      </div>
      {demoPreviewMode && <DemoWatermarkOverlay topCorner={Boolean(demoActions)} />}
    </>
  );
}

export default function InviteExperience({
  data,
  weddingId,
  embedded = false,
  guest,
  visibleEvents,
  personalizedInviteMode = false,
  requirePersonalizedInvite = false,
  enableResponsiveOpeningVideo = true,
  previewMode = false,
  previewOnlyRsvp = false,
  previewScrollFrame = false,
  forceSectionsVisible = false,
  forceEventsVisible = false,
  demoPreviewMode = false,
  demoActions,
  onDemoReveal,
  openInvitation,
}: InviteExperienceProps) {
  const eventsToShow = requirePersonalizedInvite ? [] : visibleEvents ?? data.events;
  const sectionConfig = getWeddingSectionConfig(data, { visibleEvents: eventsToShow }).map((section) => {
    if (requirePersonalizedInvite && section.type === 'rsvp') {
      return { ...section, enabled: true };
    }

    if (
      (forceEventsVisible && section.type === 'events' && eventsToShow.length > 0)
      || (openInvitation && section.type === 'rsvp')
    ) {
      return { ...section, enabled: true };
    }

    return section;
  });

  return (
    <ClassicInviteExperience
      key={`${data.wedding.slug}-${data.wedding.themeKey}`}
      data={data}
      weddingId={weddingId}
      embedded={embedded}
      guest={guest}
      visibleEvents={visibleEvents}
      personalizedInviteMode={personalizedInviteMode}
      requirePersonalizedInvite={requirePersonalizedInvite}
      enableResponsiveOpeningVideo={enableResponsiveOpeningVideo}
      previewMode={previewMode}
      previewOnlyRsvp={previewOnlyRsvp}
      previewScrollFrame={previewScrollFrame}
      forceSectionsVisible={forceSectionsVisible}
      demoPreviewMode={demoPreviewMode}
      demoActions={demoActions}
      onDemoReveal={onDemoReveal}
      openInvitation={openInvitation}
      eventsToShow={eventsToShow}
      sectionConfig={sectionConfig}
    />
  );
}
