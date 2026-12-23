import InvitationText from './InvitationText';
import { useEffect, useRef, useState } from 'react';
import './Section3.css';
import { typographyTextStyle } from '../data/weddingTypography';
import type { RefObject } from 'react';
import { getGuestEventInviteeCountDisplayMode, type SampleWeddingData, type WeddingEvent, type WeddingGuest } from '../data/sampleWeddingData';
import { getEventVisualByKey } from '../data/eventVisuals';
import { getOptimizedAssetPath } from '../data/assetRegistry';
import EventAnimationLayer from './EventAnimationLayer';
import { getEventDirectionsUrl } from '../lib/eventDirections';
import { getEventCalendarUrl } from '../lib/eventCalendar';

interface Section3Props {
    events: SampleWeddingData['events'];
    coupleDisplayName?: string;
    guest?: WeddingGuest;
    showAllInvitees?: boolean;
}

const getEventTextPosition = (position?: string): NonNullable<WeddingEvent['eventTextPosition']> => {
    if (position === 'middle' || position?.startsWith('center')) {
        return 'middle';
    }

    return 'top';
};

const normalizeInvitedCount = (value: unknown) => Math.max(1, Math.floor(Number(value) || 1));

const getGuestEventInvitedCountLabel = (
    event: WeddingEvent,
    guest?: WeddingGuest,
    showAllInvitees = false,
) => {
    if (showAllInvitees) return 'All';

    const count = guest
        ? guest.invitedEventCounts?.[event.id] ?? guest.invitedCount
        : event.guestInvitedCount;
    if (count === undefined) return null;
    const eventCount = normalizeInvitedCount(count);
    return guest && getGuestEventInviteeCountDisplayMode(guest, event.id) === 'all'
        ? 'All'
        : String(eventCount);
};

const particlePositions = Array.from({ length: 15 }, (_, index) => ({
    left: `${((index * 37) % 100) + 0.5}%`,
    animationDelay: `${(index % 5) * 0.4}s`,
}));

const normalizeEventCategory = (event: Pick<WeddingEvent, 'id' | 'eventKey' | 'eventName'>) => {
    const key = (event.eventKey || event.id || event.eventName).trim().toLowerCase();
    if (key.includes('haldi')) return 'haldi';
    if (key.includes('mehendi') || key.includes('mehndi')) return 'mehendi';
    if (key.includes('wedding') || key.includes('shaadi') || key.includes('nikaah') || key.includes('nikah')) return 'wedding';
    if (key.includes('sangeet')) return 'sangeet';
    if (key.includes('reception') || key.includes('walima')) return 'reception';
    return key || 'event';
};

function EventParticles({ eventCategory }: { eventCategory: string }) {
    if (eventCategory !== 'haldi' && eventCategory !== 'mehendi') return null;

    const particleClassName = eventCategory === 'haldi' ? 'haldi-particle' : 'mehendi-particle';
    const containerClassName = eventCategory === 'haldi' ? 'haldi-particles' : 'mehendi-particles';

    return (
        <div className={containerClassName}>
            {particlePositions.map((position, i) => (
                <div
                    key={`${eventCategory}-${i}`}
                    className={particleClassName}
                    style={position}
                />
            ))}
        </div>
    );
}

export function EventSection({
    event,
    sectionRef,
    showParticles,
    coupleDisplayName,
    guest,
    showAllInvitees = false,
}: {
    event: WeddingEvent;
    sectionRef?: RefObject<HTMLElement | null>;
    showParticles: boolean;
    coupleDisplayName?: string;
    guest?: WeddingGuest;
    showAllInvitees?: boolean;
}) {
    const headingStyle = typographyTextStyle(event.typography, 'heading');
    const detailsStyle = typographyTextStyle(event.typography, 'details');
    const selectedVisual = getEventVisualByKey(event.eventVisualKey);
    const eventCategory = normalizeEventCategory(event);
    const selectedImage = getOptimizedAssetPath(selectedVisual?.imageSrc);
    const foregroundImage = selectedImage ? '' : getOptimizedAssetPath(event.foregroundImageSrc);
    const backgroundImage = selectedImage ? '' : getOptimizedAssetPath(event.backgroundImageSrc);
    const resolvedTextStyle = event.eventTextStyle === 'light' || event.eventTextStyle === 'dark'
        ? event.eventTextStyle
        : selectedVisual?.defaultTextStyle ?? 'dark';
    const textPosition = getEventTextPosition(event.eventTextPosition);
    const backgroundStyle = selectedImage
        ? { backgroundImage: `url('${selectedImage}')` }
        : { backgroundImage: `url('${foregroundImage}'), url('${backgroundImage}')` };

    const mapsUrl = getEventDirectionsUrl(event.mapsUrl);
    const calendarUrl = event.eventShowCalendar !== false ? getEventCalendarUrl(event, coupleDisplayName) : undefined;
    const invitedCount = showAllInvitees || event.eventShowInvitedCount === true
        ? getGuestEventInvitedCountLabel(event, guest, showAllInvitees)
        : null;

    return (
        <section
            ref={sectionRef}
            className={[
                'section-wrapper',
                'event-section',
                selectedImage ? '' : `${eventCategory}-bg`,
                selectedImage ? 'event-section-selected-visual' : '',
                `event-section-text-${resolvedTextStyle}`,
                `event-section-text-position-${textPosition}`,
            ].filter(Boolean).join(' ')}
            style={backgroundStyle}
        >
            {showParticles && <EventParticles eventCategory={eventCategory} />}
            <EventAnimationLayer animationKey={event.eventAnimationKey} eventCategory={eventCategory} />

            <div className="event-content-overlay">
                <div className="event-text-panel">
                <h3 style={headingStyle} className={`event-title ${eventCategory === 'wedding' ? 'wedding-title' : ''}`}>
                    {event.eventName}
                </h3>
                <div className="event-details" style={detailsStyle}>
                    <p>{event.date}</p>
                    <p>{event.startTime}</p>
                    <p><InvitationText text={event.venueName} /></p>
                    <p><InvitationText text={event.city} /></p>
                    {invitedCount !== null && <p className="event-invited-count" style={detailsStyle}>Invitees: {invitedCount}</p>}
                </div>
                <div className="event-actions">
                    {calendarUrl && (
                        <button style={detailsStyle} className={`minimal-link-btn ${eventCategory === 'mehendi' || eventCategory === 'wedding' ? 'micro-interaction' : ''}`} onClick={() => window.open(calendarUrl, '_blank', 'noopener,noreferrer')}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                            Add to Calendar
                        </button>
                    )}
                    {mapsUrl && (
                        <a style={detailsStyle} className="minimal-link-btn" href={mapsUrl} target="_blank" rel="noopener noreferrer">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>
                            Directions
                        </a>
                    )}
                </div>
            </div>
            </div>
        </section>
    );
}

export default function Section3({ events, coupleDisplayName, guest, showAllInvitees = false }: Section3Props) {
    const haldiRef = useRef<HTMLElement>(null);
    const mehendiRef = useRef<HTMLElement>(null);
    const [showHaldiParticles, setShowHaldiParticles] = useState(false);
    const [showMehendiParticles, setShowMehendiParticles] = useState(false);

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.target === haldiRef.current && entry.isIntersecting && !showHaldiParticles) {
                        setShowHaldiParticles(true);
                    }
                    if (entry.target === mehendiRef.current && entry.isIntersecting && !showMehendiParticles) {
                        setShowMehendiParticles(true);
                    }
                });
            },
            { threshold: 0.3 }
        );

        if (haldiRef.current) observer.observe(haldiRef.current);
        if (mehendiRef.current) observer.observe(mehendiRef.current);
        return () => observer.disconnect();
    }, [showHaldiParticles, showMehendiParticles]);

    return (
        <div id="invited-events" className="events-container">
            {events.map((event) => (
                <EventSection
                    key={event.id}
                    event={event}
                    coupleDisplayName={coupleDisplayName}
                    guest={guest}
                    showAllInvitees={showAllInvitees}
                    sectionRef={normalizeEventCategory(event) === 'haldi' ? haldiRef : normalizeEventCategory(event) === 'mehendi' ? mehendiRef : undefined}
                    showParticles={
                        (normalizeEventCategory(event) === 'haldi' && showHaldiParticles) ||
                        (normalizeEventCategory(event) === 'mehendi' && showMehendiParticles)
                    }
                />
            ))}
        </div>
    );
}

