import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import './Section4.css';
import {
    getGuestEventInviteeCountDisplayMode,
    mockRsvpResponsesStorageKey,
    type MealPreference,
    type RsvpResponse,
    type RsvpStatus,
    type SampleWeddingData,
    type StoredRsvpResponse,
    type WeddingEvent,
    type WeddingGuest,
} from '../data/sampleWeddingData';
import { loadSupabasePersonalizedRsvpResponses, saveSupabaseRsvpSubmission } from '../lib/supabaseWeddingData';
import { getOptimizedAssetPath } from '../data/assetRegistry';
import { getEventDirectionsUrl } from '../lib/eventDirections';

interface Section4Props {
    rsvp: SampleWeddingData['rsvp'];
    weddingId?: string;
    weddingSlug: string;
    events: WeddingEvent[];
    guest?: WeddingGuest;
    personalizedInviteMode?: boolean;
    previewOnly?: boolean;
}

const normalizeInvitedCount = (value: unknown) => Math.max(1, Math.floor(Number(value) || 1));

const getEventInvitedCountValue = (event: WeddingEvent, guest: WeddingGuest) => (
    normalizeInvitedCount(guest.invitedEventCounts?.[event.id] ?? event.guestInvitedCount ?? guest.invitedCount)
);

const getEventInvitedCountLabel = (event: WeddingEvent, guest: WeddingGuest) => {
    const eventCount = getEventInvitedCountValue(event, guest);
    return getGuestEventInviteeCountDisplayMode(guest, event.id) === 'all' ? 'All' : String(eventCount);
};

const loadStoredRsvpResponses = () => {
    try {
        return JSON.parse(window.localStorage.getItem(mockRsvpResponsesStorageKey) ?? '[]') as StoredRsvpResponse[];
    } catch {
        return [];
    }
};

export default function Section4({ rsvp, weddingId, weddingSlug, events, guest, personalizedInviteMode = false, previewOnly = false }: Section4Props) {
    const backgroundImageSrc = getOptimizedAssetPath(rsvp.backgroundImageSrc);
    const rsvpSectionStyle = backgroundImageSrc
        ? ({ '--rsvp-background-image': 'url(' + JSON.stringify(backgroundImageSrc) + ')' } as CSSProperties)
        : undefined;
    const rsvpBackgroundClassName = backgroundImageSrc ? ' has-custom-background' : '';
    const [responses, setResponses] = useState<RsvpResponse[]>(() => (
        events.map((event) => {
            const stored = guest && !previewOnly
                ? loadStoredRsvpResponses().find((response) => (
                    response.weddingSlug === weddingSlug &&
                    response.guestId === guest.id &&
                    response.eventId === event.id
                ))
                : undefined;

            return {
                guestId: guest?.id ?? 'public',
                eventId: event.id,
                status: stored?.status ?? '',
                mealPreference: stored?.mealPreference ?? '',
                attendingCount: stored?.attendingCount,
                updatedAt: stored?.updatedAt,
            };
        })
    ));
    const [mealPreference, setMealPreference] = useState<MealPreference>(() => {
        if (!guest) return '';
        if (guest.mealPreference) return guest.mealPreference;
        if (previewOnly) return '';
        return loadStoredRsvpResponses().find((response) => (
            response.weddingSlug === weddingSlug &&
            response.guestId === guest.id &&
            response.mealPreference
        ))?.mealPreference ?? '';
    });
    const [submitted, setSubmitted] = useState(false);
    const [submitError, setSubmitError] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(!previewOnly && weddingId && guest ? 'loading' : 'ready');
    const [loadAttempt, setLoadAttempt] = useState(0);
    const submissionInFlight = useRef(false);
    const successMessageRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let mounted = true;

        const loadResponses = async () => {
            if (previewOnly || !weddingId || !guest) return;
            try {
                const result = await loadSupabasePersonalizedRsvpResponses(weddingSlug, guest.inviteCode);
                if (!mounted) return;
                if (result.error) {
                    setLoadState('error');
                    return;
                }

                setResponses(events.map((event) => {
                    const stored = result.responses.find((response) => response.eventId === event.id);
                    return {
                        guestId: guest.id,
                        eventId: event.id,
                        status: stored?.status ?? '',
                        mealPreference: guest.mealPreference ?? stored?.mealPreference ?? '',
                        attendingCount: stored?.status === 'yes'
                            ? Math.max(1, Math.min(stored.attendingCount || getEventInvitedCountValue(event, guest), getEventInvitedCountValue(event, guest)))
                            : stored?.attendingCount,
                        updatedAt: stored?.updatedAt,
                    };
                }));
                setMealPreference(guest.mealPreference ?? result.responses.find((response) => response.mealPreference)?.mealPreference ?? '');
                setLoadState('ready');
            } catch {
                if (mounted) setLoadState('error');
            }
        };

        void loadResponses();

        return () => {
            mounted = false;
        };
    }, [events, guest, weddingId, weddingSlug, loadAttempt, previewOnly]);

    useEffect(() => {
        if (!submitted) return;

        const frameId = window.requestAnimationFrame(() => {
            successMessageRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
            });
        });

        return () => window.cancelAnimationFrame(frameId);
    }, [submitted]);

    const hasPositiveResponse = useMemo(() => (
        responses.some((response) => response.status === 'yes' || response.status === 'maybe')
    ), [responses]);
    const answeredCount = useMemo(() => (
        responses.filter((response) => response.status).length
    ), [responses]);

    if (!personalizedInviteMode || !guest) {
        return (
            <section className={`section-wrapper section-4 rsvp-section${rsvpBackgroundClassName}`} style={rsvpSectionStyle}>
                <div className="rsvp-container">
                    <div className="rsvp-header-area">
                        <h2 className="rsvp-title">{rsvp.title}</h2>
                    </div>
                    <div className="rsvp-step fade-in success-step">
                        <p className="success-text public-rsvp-message">Please open your personalized invitation link to view your event details and RSVP.</p>
                    </div>
                </div>
            </section>
        );
    }

    const updateStatus = (eventId: string, status: RsvpStatus) => {
        setSubmitted(false);
        setSubmitError('');
        const event = events.find((item) => item.id === eventId);
        const defaultAttendingCount = event && guest ? getEventInvitedCountValue(event, guest) : 1;
        setResponses((current) => current.map((response) => (
            response.eventId === eventId
                ? {
                    ...response,
                    status,
                    attendingCount: status === 'yes' ? Math.max(1, Math.min(normalizeInvitedCount(response.attendingCount || defaultAttendingCount), defaultAttendingCount)) : 0,
                    updatedAt: new Date().toISOString(),
                }
                : response
        )));
    };

    const updateAttendingCount = (eventId: string, value: number, maxCount: number) => {
        setSubmitted(false);
        setSubmitError('');
        const attendingCount = Math.max(0, Math.min(Math.floor(Number(value) || 0), maxCount));
        setResponses((current) => current.map((response) => (
            response.eventId === eventId
                ? {
                    ...response,
                    status: attendingCount > 0 ? 'yes' : 'no',
                    attendingCount,
                    updatedAt: new Date().toISOString(),
                }
                : response
        )));
    };

    const handleSubmit = async () => {
        if (submissionInFlight.current || loadState !== 'ready') return;
        if (!answeredCount) {
            setSubmitError('Please answer at least one event before submitting.');
            return;
        }
        submissionInFlight.current = true;
        setIsSubmitting(true);
        setSubmitError('');
        try {
            const updatedAt = new Date().toISOString();
            const mealValue = hasPositiveResponse && rsvp.mealPreferenceEnabled ? mealPreference : '';

            if (!previewOnly && weddingId) {
                const result = await saveSupabaseRsvpSubmission({
                    weddingId,
                    weddingSlug,
                    guest,
                    responses: responses.map((response) => ({ eventId: response.eventId, status: response.status, attendingCount: response.attendingCount })),
                    mealPreference: mealValue,
                    events,
                });

                if (result.error) {
                    console.warn('Could not submit RSVP', result.error);
                    setSubmitError('We could not save your RSVP. Your answers are still here. Please try again.');
                    return;
                }
            } else if (!previewOnly) {
                const storedResponses = loadStoredRsvpResponses();
                const submittedResponses: StoredRsvpResponse[] = responses.map((response) => ({
                    ...response,
                    weddingSlug,
                    inviteCode: guest.inviteCode,
                    mealPreference: mealValue,
                    updatedAt,
                }));
                const submittedEventIds = new Set(submittedResponses.map((response) => response.eventId));
                const remainingResponses = storedResponses.filter((response) => !(
                    response.weddingSlug === weddingSlug &&
                    response.guestId === guest.id &&
                    submittedEventIds.has(response.eventId)
                ));

                window.localStorage.setItem(
                    mockRsvpResponsesStorageKey,
                    JSON.stringify([...remainingResponses, ...submittedResponses])
                );
            }
            setResponses((current) => current.map((response) => ({
                ...response,
                mealPreference: mealValue,
                updatedAt,
            })));
            setSubmitted(true);
        } catch {
            setSubmitError('We could not save your RSVP. Your answers are still here. Please try again.');
        } finally {
            submissionInFlight.current = false;
            setIsSubmitting(false);
        }
    };

    return (
        <section id="invitation-rsvp" className={`section-wrapper section-4 rsvp-section personalized-rsvp-section${rsvpBackgroundClassName}`} style={rsvpSectionStyle}>
            <div className="rsvp-container personalized-rsvp-container">
                <div className="rsvp-header-area compact-rsvp-header">
                    <div className="step-indicator">{guest.guestName}</div>
                    <h2 className="rsvp-title">{rsvp.title}</h2>
                    <p className="rsvp-helper-text">Please confirm your attendance for each event below.</p>
                    <p className="rsvp-progress-text">{answeredCount} of {events.length} events answered</p>
                    {rsvp.subtitle && <p>{rsvp.subtitle}</p>}
                </div>

                {loadState === 'loading' && <p role="status">Loading your previous RSVP…</p>}
                {loadState === 'error' && <div role="alert" className="rsvp-step">
                    <p>We couldn't load your previous RSVP. Please try again before making changes.</p>
                    <button className="rsvp-submit-btn" type="button" onClick={() => {
                        setLoadState('loading');
                        setLoadAttempt(attempt => attempt + 1);
                    }}>Try again</button>
                </div>}
                {loadState === 'ready' && !events.length && <p>No events are currently assigned to this invitation. Please contact the couple.</p>}
                {loadState === 'ready' && events.length > 0 && !submitted && <>
                <div className="rsvp-event-list compact-rsvp-list">
                    {events.map((event) => {
                        const response = responses.find((item) => item.eventId === event.id);
                        const selectedStatus = response?.status ?? '';
                        const maxAttendingCount = getEventInvitedCountValue(event, guest);
                        const attendingCount = Math.max(0, Math.min(Math.floor(Number(response?.attendingCount ?? maxAttendingCount) || 0), maxAttendingCount));
                        const invitedCount = event.eventShowInvitedCount === true ? getEventInvitedCountLabel(event, guest) : null;
                        return (
                            <div className="rsvp-event-row fade-in" key={event.id}>
                                <div className="rsvp-event-copy">
                                    <h3>{event.eventName}</h3>
                                    <p>{event.date} - {event.startTime}</p>
                                    {(event.venueName || event.city) && <p>{[event.venueName, event.city].filter(Boolean).join(", ")}</p>}
                                    {getEventDirectionsUrl(event.mapsUrl) && <a className="rsvp-directions" href={getEventDirectionsUrl(event.mapsUrl)} target="_blank" rel="noopener noreferrer">Directions</a>}
                                    {invitedCount !== null && <p className="rsvp-event-invited-count">Invitees: {invitedCount}</p>}
                                </div>
                                <div className="rsvp-segmented-control">
                                    {(['yes', 'no', 'maybe'] as RsvpStatus[]).map((status) => (
                                        <button
                                            key={status}
                                            type="button"
                                            className={selectedStatus === status ? 'selected' : ''}
                                            aria-pressed={selectedStatus === status}
                                            disabled={isSubmitting}
                                            onClick={() => updateStatus(event.id, status)}
                                        >
                                            {status === 'yes' && 'Yes'}
                                            {status === 'no' && 'No'}
                                            {status === 'maybe' && 'Maybe'}
                                        </button>
                                    ))}
                                </div>
                                {rsvp.attendingCountEnabled && selectedStatus === 'yes' && (
                                    <label className="rsvp-attending-count-field">
                                        <span>How many people will attend?</span>
                                        <select
                                            aria-label={`Number of people attending ${event.eventName}`}
                                            value={attendingCount}
                                            disabled={isSubmitting}
                                            onChange={(inputEvent) => updateAttendingCount(event.id, Number(inputEvent.target.value), maxAttendingCount)}
                                        >
                                            {Array.from({ length: maxAttendingCount + 1 }, (_, count) => <option key={count} value={count}>{count}</option>)}
                                        </select>
                                    </label>
                                )}
                            </div>
                        );
                    })}
                </div>

                {hasPositiveResponse && rsvp.mealPreferenceEnabled && (
                    <div className="rsvp-meal-panel fade-in">
                        <h3>Meal Preference</h3>
                        <p>Please select one preference for your family/group.</p>
                        <div className="rsvp-meal-options">
                            {(['veg', 'nonVeg', 'jain'] as MealPreference[]).map((meal) => (
                                <button
                                    key={meal}
                                    type="button"
                                    className={`rsvp-pill-btn micro-interaction ${mealPreference === meal ? 'selected' : ''}`}
                                    disabled={isSubmitting}
                                    onClick={() => setMealPreference(meal)}
                                >
                                    {meal === 'veg' && rsvp.mealOptions.veg}
                                    {meal === 'nonVeg' && rsvp.mealOptions.nonVeg}
                                    {meal === 'jain' && rsvp.mealOptions.jain}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                <button className="rsvp-submit-btn micro-interaction" type="button" disabled={isSubmitting} onClick={handleSubmit}>
                    {isSubmitting ? 'Saving RSVP…' : 'Submit RSVP'}
                </button>
                </>}

                {submitted && (
                    <div ref={successMessageRef} className="rsvp-step success-step rsvp-submit-success" role="status" aria-live="polite">
                        <h3>{previewOnly ? 'Preview RSVP completed' : 'RSVP saved'}</h3>
                        {previewOnly && <p className="success-text">This test response was not saved.</p>}
                        {rsvp.successMessage.map((message) => (
                            <p key={message} className="success-text">{message}</p>
                        ))}
                        <button className="rsvp-submit-btn" type="button" onClick={() => setSubmitted(false)}>Edit response</button>
                    </div>
                )}
                {submitError && (
                    <div className="rsvp-step fade-in success-step" role="alert">
                        <p className="success-text">{submitError}</p>
                    </div>
                )}
            </div>
        </section>
    );
}



