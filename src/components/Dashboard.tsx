import { Component, Fragment, lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import {
    Check,
    CheckCircle2,
    CircleAlert,
    Clock3,
    LockKeyhole,
    Pencil,
    CalendarCheck,
    Globe2,
    LayoutDashboard,
    MessageCircle,
    Plus,
    RefreshCw,
    Settings2,
    Users,
} from 'lucide-react';
const DashboardDevicePreview = lazy(() => import('./DashboardDevicePreview'));
import OpeningRevealScrollPrompt from './OpeningRevealScrollPrompt';
import { EventSection as Theme1EventPreviewSection } from './Section3';
import Section2 from './Section2';
import Section5 from './Section5';
import WeddingMediaLibrary from './WeddingMediaLibrary';
import OpenInvitationsPanel from './OpenInvitationsPanel';
import './Dashboard.css';
import TypographyAppearance from './TypographyAppearance';
import { mergeSectionTypography, normalizeSectionTypography } from '../data/weddingTypography';
import DashboardGuestInvitationActions from './DashboardGuestInvitationActions';
import WhatsAppMessageEditor from './WhatsAppMessageEditor';
import { isDashboardWhatsAppSent, useDashboardWhatsApp } from '../lib/dashboardWhatsApp';
import { getGuestRsvpProgress } from '../lib/dashboardGuestInvitations';
import { eventTimeZoneOptions, getEventCalendarUrl, getEventTimeZone } from '../lib/eventCalendar';
import { mergeDashboardEvents, recoveredDashboardEventId, remapDashboardEventIds, remapGuestEventIds } from '../lib/dashboardEventRecovery';
import { useAuth } from '../context/authContextState';
import { createAuthenticatedDataClient } from '../lib/supabaseClient';
import { updateWeddingPaymentStatus, validateWeddingSlug } from '../lib/weddingOnboarding';
import { useLivePaddlePayment, type WeddingControls } from '../lib/paddleLive';
import PaddleLivePayment from './PaddleLivePayment';
import BillingCountry from './BillingCountry';
import PaymentProgress from './PaymentProgress';
import {
    createSupabaseEvent,
    deleteSupabaseEvent,
    deleteSupabaseGuests,
    importSupabaseGuests,
    loadSupabaseRsvpResponses,
    loadSupabaseWeddingGuests,
    loadSupabaseWeddingBundle,
    saveSupabaseGuestDraft,
    saveSupabaseWeddingDashboard,
} from '../lib/supabaseWeddingData';
import {
    isPersistedGuestMessageId,
    loadGuestMessageHistory,
    recordGuestMessageSent,
    removeGuestMessageHistoryEntry,
    type GuestMessageHistoryEntry,
    type GuestMessageType,
} from '../lib/guestMessageHistory';
import {
    DEFAULT_GUEST_RECORD_LIMIT,
    DEFAULT_INVITEE_LIMIT,
    MAX_GUEST_CSV_BYTES,
    MAX_GUEST_FAMILY_SIZE,
    canManageGuests,
    canUpgradePlan,
    canViewRsvpDashboard,
    defaultDashboardWeddingSlug,
    getPackageDisplayLabel,
    mockAdminWeddingsStorageKey,
    mockDashboardDraftStorageKey,
    mockRsvpResponsesStorageKey,
    getWeddingBySlug,
    hasRsvpAccess,
    sampleWeddingData,
    type SampleWeddingData,
    type StoredRsvpResponse,
    type WeddingEvent,
    type WeddingGuest,
    type InviteeCountDisplayMode,
    getGuestEventInviteeCountDisplayMode,
} from '../data/sampleWeddingData';
import {
    buildManualPaymentWhatsAppUrl,
    buildPaymentWhatsAppUrl,
    buildDowngradeWhatsAppUrl,
    buildRsvpUpgradeWhatsAppUrl,
    packageDetails,
    paymentConfig,
    paymentStatusDescriptions,
    paymentStatusLabels,
    type PaymentWhatsAppContext,
} from '../data/paymentConfig';
import {
    eventVisuals,
    getEventVisualByKey,
    getRecommendedVisualForEvent,
    type EventVisual,
} from '../data/eventVisuals';
import {
    eventAnimationOptionLabels,
    eventAnimationOptions,
    getEventAnimationLabel,
    isEventAnimationRecommended,
    normalizeEventAnimationKey,
} from '../data/eventAnimations';
import { getOpeningRevealCrossfadeProgress, openingRevealCrossfadeSeconds } from '../data/openingReveal';
import {
    getAllClosingGalleryPresetPhotos,
    getAllOpeningRevealAnimations,
    getAllRevealedImages,
    getAllStoryImages,
    getAudioAssets,
    resolveAssetPath,
} from '../data/assetRegistry';
import {
    defaultWhatsAppInviteMessage,
    defaultWhatsAppReminderMessage,
    getDefaultWhatsAppPreviewDescription,
    getDefaultWhatsAppPreviewTitle,
    normalizeWhatsAppInviteMessage,
    formatWhatsAppSharingMessage,
} from '../data/whatsappInviteMessages';
import {
    deleteWeddingMedia,
    loadWeddingMedia,
    uploadWeddingMedia,
    type WeddingMediaAsset,
    type WeddingMediaSection,
} from '../lib/weddingMedia';
import { getGuestPhoneIdentity, getGuestPhoneInput, validateGuestPhone } from '../lib/guestPhone';
import GuestPhoneField from './GuestPhoneField';

type DashboardTab = 'overview' | 'opening-reveal' | 'our-story' | 'couple' | 'events' | 'guests' | 'open-invitations' | 'rsvp-settings' | 'rsvp' | 'closing-gallery' | 'link-preview' | 'whatsapp-templates' | 'preview';
const invitationViews = [
    { id: 'individual', title: 'Individual invitations' },
    { id: 'open', title: 'Group invitations' },
] as const;
type InvitationManagementView = (typeof invitationViews)[number]['id'];
type WebsiteActivationState = 'unpaid' | 'verification-pending' | 'publishing-pending' | 'live' | 'suspended';
type CsvImportMode = 'append' | 'replace';
type GuestCsvIssueLevel = 'error' | 'warning';
type GuestCsvIssue = {
    level: GuestCsvIssueLevel;
    message: string;
    row?: number;
    column?: string;
    value?: string;
};
type GuestCsvAnalysis = {
    fileName: string;
    guests: WeddingGuest[];
    issues: GuestCsvIssue[];
    totalRows: number;
    validRows: number;
    resultingGuestEntries: number;
    resultingPeople: number;
    preservedGuests: number;
    phoneNormalizations: Array<{ row: number; input: string; canonical: string }>;
};
type ParsedCsvResult = {
    rows: string[][];
    error: string;
};

const guestCsvRequiredHeaders = ['guestName', 'phone'];
const guestCsvGuestNameMaxLength = 120;
const guestCsvPhoneMaxLength = 40;
const guestCsvCategoryMaxLength = 80;

const formatGuestCsvIssue = (issue: GuestCsvIssue) => {
    const location = [issue.row ? `Row ${issue.row}` : '', issue.column ?? ''].filter(Boolean).join(' - ');
    return `${location ? `${location}: ` : ''}${issue.message}`;
};

const normalizeGuestMatchValue = (value: string) => value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
const getGuestIdentityKey = (guestName: string, phone: string) => (
    `${normalizeGuestMatchValue(guestName)}|${getGuestPhoneIdentity(phone)}`
);
type DashboardMode = 'couple' | 'admin';
type GuestWhatsAppFilter = 'all' | 'invite-not-sent' | 'invite-sent' | 'needs-reminder' | 'no-reminders' | 'reminders-sent' | 'multiple-reminders' | 'delivered' | 'read' | 'failed';
type GuestRsvpFilter = 'all' | 'no-response' | 'pending' | 'complete' | 'attending' | 'maybe' | 'declined';
type GuestActivityFilter = 'all' | 'never' | 'last-7-days' | 'older-than-7-days';
type GuestReadinessFilter = 'all' | 'ready' | 'needs-attention' | 'save-issue';
type GuestSavePhase = 'pending' | 'saving' | 'saved' | 'error';
type GuestSaveState = {
    phase: GuestSavePhase;
    message?: string;
};
type DashboardUnsavedValueChange = {
    path: string;
    savedValue: unknown;
    currentValue: unknown;
};
type DashboardUnsavedGuestChange = {
    dirtyId: string;
    resolvedId: string;
    guestName: string;
    saveState: GuestSaveState['phase'] | 'untracked';
    saveMessage?: string;
    changes: DashboardUnsavedValueChange[];
    note: string;
};
type DashboardUnsavedChangesReport = {
    hasUnsavedChanges: boolean;
    websiteChanges: DashboardUnsavedValueChange[];
    guestChanges: DashboardUnsavedGuestChange[];
    dirtyGuestIds: string[];
};
type ShaadiNyotaDebugApi = Record<string, unknown> & {
    unsavedChanges?: () => DashboardUnsavedChangesReport;
};
type ShaadiNyotaDebugWindow = Window & {
    shaadiNyotaDebug?: ShaadiNyotaDebugApi;
};

const cloneGuestDraft = (guest: WeddingGuest): WeddingGuest => ({
    ...guest,
    invitedEventIds: [...guest.invitedEventIds],
    invitedEventCounts: { ...(guest.invitedEventCounts ?? {}) },
    invitedEventDisplayModes: { ...(guest.invitedEventDisplayModes ?? {}) },
});

const getGuestDraftSignature = (guest: WeddingGuest) => JSON.stringify({
    guestName: guest.guestName,
    phone: guest.phone,
    invitedCount: guest.invitedCount,
    category: guest.category,
    inviteCode: guest.inviteCode,
    mealPreference: guest.mealPreference,
    invitedEventIds: [...guest.invitedEventIds].sort(),
    invitedEventCounts: Object.fromEntries(Object.entries(guest.invitedEventCounts ?? {}).sort(([left], [right]) => left.localeCompare(right))),
    invitedEventDisplayModes: Object.fromEntries(Object.entries(guest.invitedEventDisplayModes ?? {}).sort(([left], [right]) => left.localeCompare(right))),
});
const isGuestSaveVersionConflict = (code?: string, detail?: string) => (
    code === '40001' || detail?.toLowerCase().includes('changed in another session') === true
);
const orderDraftFields = (_key: string, value: unknown) => (
    value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
        : value
);
const getWeddingContentDraftSignature = (wedding: SampleWeddingData) => JSON.stringify({
    ...wedding,
    wedding: {
        ...wedding.wedding,
        status: '',
        paymentStatus: '',
        updatedAt: '',
        publishedAt: undefined,
    },
    rsvp: { ...wedding.rsvp, guests: [] },
}, orderDraftFields);

const collectUnsavedValueChanges = (
    savedValue: unknown,
    currentValue: unknown,
    path = '',
): DashboardUnsavedValueChange[] => {
    if (Object.is(savedValue, currentValue)) return [];

    const savedIsObject = typeof savedValue === 'object' && savedValue !== null;
    const currentIsObject = typeof currentValue === 'object' && currentValue !== null;
    if (!savedIsObject || !currentIsObject) {
        return [{ path: path || '(root)', savedValue, currentValue }];
    }

    if (Array.isArray(savedValue) || Array.isArray(currentValue)) {
        if (!Array.isArray(savedValue) || !Array.isArray(currentValue)) {
            return [{ path: path || '(root)', savedValue, currentValue }];
        }

        const changes: DashboardUnsavedValueChange[] = [];
        const maxLength = Math.max(savedValue.length, currentValue.length);
        for (let index = 0; index < maxLength; index += 1) {
            changes.push(...collectUnsavedValueChanges(
                savedValue[index],
                currentValue[index],
                `${path}[${index}]`,
            ));
        }
        return changes;
    }

    const savedRecord = savedValue as Record<string, unknown>;
    const currentRecord = currentValue as Record<string, unknown>;
    const keys = Array.from(new Set([
        ...Object.keys(savedRecord),
        ...Object.keys(currentRecord),
    ])).sort((left, right) => left.localeCompare(right));

    return keys.flatMap((key) => collectUnsavedValueChanges(
        savedRecord[key],
        currentRecord[key],
        path ? `${path}.${key}` : key,
    ));
};



class DashboardPreviewErrorBoundary extends Component<{
    children: ReactNode;
    resetKey: string;
    onError: (error: unknown) => void;
}, { hasError: boolean }> {
    state = { hasError: false };

    static getDerivedStateFromError() {
        return { hasError: true };
    }

    componentDidCatch(error: unknown) {
        this.props.onError(error);
    }

    componentDidUpdate(previousProps: { resetKey: string }) {
        if (previousProps.resetKey !== this.props.resetKey && this.state.hasError) {
            this.setState({ hasError: false });
        }
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="dashboard-preview-error">
                    Could not load preview. Please refresh or try again.
                </div>
            );
        }

        return this.props.children;
    }
}

const dashboardTabGroups: Array<{ label: string; shortLabel?: string; icon: typeof LayoutDashboard; tabs: Array<{ id: DashboardTab; label: string }> }> = [
    { label: 'Overview', icon: LayoutDashboard, tabs: [{ id: 'overview', label: 'Overview' }] },
    { label: 'Website', icon: Globe2, tabs: [
        { id: 'opening-reveal', label: 'Opening' },
        { id: 'our-story', label: 'Our Story' },
        { id: 'events', label: 'Events' },
        { id: 'closing-gallery', label: 'Closing Gallery' },
        { id: 'link-preview', label: 'Link preview' },
        { id: 'whatsapp-templates', label: 'WhatsApp messages' },
    ] },
    { label: 'Guests & Invitations', shortLabel: 'Guests', icon: Users, tabs: [{ id: 'guests', label: 'Guests & Invitations' }] },
    { label: 'RSVPs', icon: CalendarCheck, tabs: [{ id: 'rsvp', label: 'Responses' }, { id: 'rsvp-settings', label: 'Form settings' }] },
];

const getWebsiteActivationState = (wedding: SampleWeddingData['wedding']): WebsiteActivationState => {
    if (wedding.status === 'suspended') return 'suspended';
    if (wedding.paymentStatus === 'manual_pending' || wedding.paymentStatus === 'ref_pending') {
        return 'verification-pending';
    }
    if (wedding.paymentStatus !== 'paid') return 'unpaid';
    if (wedding.status === 'published') return 'live';
    return 'publishing-pending';
};

const websiteActivationLabels: Record<WebsiteActivationState, string> = {
    unpaid: 'Not live',
    'verification-pending': 'Verification pending',
    'publishing-pending': 'Publishing pending',
    live: 'Live',
    suspended: 'Unavailable',
};
const websiteActivationDescriptions: Record<WebsiteActivationState, string> = {
    unpaid: 'Edit and preview your invitation before payment.',
    'verification-pending': 'Your payment is being checked.',
    'publishing-pending': 'Payment is verified. Your site is awaiting publication.',
    live: 'Your wedding website is ready to share.',
    suspended: 'Contact support to restore your website.',
};
const revealAnimationOptions = getAllOpeningRevealAnimations().map((option) => ({
    key: option.id,
    label: option.label,
    revealStyle: option.revealStyle,
    videoSrc: resolveAssetPath(option.videoSrc),
    posterSrc: resolveAssetPath(option.posterSrc),
    revealImageShowAtSeconds: option.revealImageShowAtSeconds,
    heroFadeAtSeconds: option.heroFadeAtSeconds,
    themeLabel: option.disabled ? 'Unavailable' : 'Reveal Animation',
    disabled: option.disabled,
    helper: option.helper,
}));
const revealedImageOptions = getAllRevealedImages().map((option) => ({
    key: option.id,
    label: option.label,
    imageType: option.imageType,
    imageSrc: resolveAssetPath(option.src),
    thumbnailSrc: resolveAssetPath(option.thumbnailSrc ?? option.previewSrc ?? option.src),
    altText: option.altText,
    themeLabel: 'Reveal Image Library',
    helper: option.helper,
}));
const storyImageOptions = getAllStoryImages().map((option) => ({
    key: option.id,
    label: option.label,
    imageSrc: resolveAssetPath(option.src),
    thumbnailSrc: resolveAssetPath(option.thumbnailSrc ?? option.previewSrc ?? option.src),
    altText: option.altText,
    themeLabel: 'Our Story Library',
    visibility: option.visibility,
}));
const closingImagePresets = getAllClosingGalleryPresetPhotos().map((option) => ({
    key: option.id,
    label: option.label,
    imageSrc: resolveAssetPath(option.src),
    thumbnailSrc: resolveAssetPath(option.thumbnailSrc ?? option.previewSrc ?? option.src),
    themeLabel: option.sourceTheme === 'theme-2' ? 'Scroll Opening' : 'Preset Library',
}));
const sectionBackgroundPresets = [
    { key: 'plain', label: 'Plain', helper: 'Default clean section background', imageSrc: '' },
    { key: 'ivory-texture', label: 'Ivory Texture', helper: 'Soft paper texture', imageSrc: '/assets/shared/backgrounds/texture-background-ivory-01.png' },
    { key: 'floral-wash', label: 'Floral Wash', helper: 'Warm floral texture', imageSrc: '/assets/closing-gallery/backgrounds/closing-bg-scroll-floral-01.png' },
];
const musicOptions = Array.from(
    new Map(getAudioAssets().map((option) => [resolveAssetPath(option.src), option])).values()
).map((option) => ({
    value: resolveAssetPath(option.src),
    label: option.label,
}));
const musicOptionLabels = Object.fromEntries(musicOptions.map((option) => [option.value, option.label]));
const closingGalleryMaxImages = 3;
const discardUnsavedChangesLabel = 'Discard Unsaved Changes';
const rsvpStatusLabels: Record<string, string> = {
    yes: 'Yes',
    no: 'No',
    maybe: 'Maybe',
    pending: 'Pending',
    '': 'Pending',
};
const revealStyleLabels: Record<string, string> = {
    envelope: 'Envelope Opening',
    scroll: 'Scroll Opening',
    'palace-door': 'Palace Door Opening',
};
const revealImageTypeLabels: Record<string, string> = {
    blessing: 'Blessing',
    couple: 'Couple Image',
    floral: 'Decorative',
};
const eventTypeOptions = ['', 'haldi', 'mehendi', 'sangeet', 'wedding', 'reception', 'custom'];
const eventTypeLabels: Record<string, string> = {
    '': 'Auto',
    haldi: 'Haldi',
    mehendi: 'Mehendi',
    sangeet: 'Sangeet',
    wedding: 'Wedding / Nikaah',
    reception: 'Reception / Walima',
    custom: 'Custom',
    generic: 'Generic',
};
const eventVisualStyleLabels: Record<string, string> = {
    premium: 'Premium',
    sketch: 'Sketch',
    faceless: 'Faceless',
};
const eventTextStyleOptions = ['auto', 'light', 'dark'];
const eventTextStyleLabels: Record<string, string> = {
    auto: 'Automatic',
    light: 'Light text',
    dark: 'Dark text',
};
const eventTextPositionOptions = ['top', 'middle'];
const eventTextPositionLabels: Record<string, string> = {
    top: 'Top',
    middle: 'Middle',
};
const normalizeEventTextPositionOption = (position?: string): NonNullable<WeddingEvent['eventTextPosition']> => {
    if (position === 'middle' || position?.startsWith('center')) {
        return 'middle';
    }

    return 'top';
};
const eventAnimationKeys = eventAnimationOptions.map((option) => option.id);
const dashboardBaseWedding = getWeddingBySlug(defaultDashboardWeddingSlug) ?? sampleWeddingData;
const isScrollReveal = (hero: SampleWeddingData['hero']) => (
    hero.revealStyle === 'scroll' ||
    hero.videoSrc.includes('/assets/theme-2/main-hero-video.mp4')
);

const cloneWedding = (wedding: SampleWeddingData): SampleWeddingData => {
    return JSON.parse(JSON.stringify(wedding)) as SampleWeddingData;
};

const applyAdminFields = (wedding: SampleWeddingData): SampleWeddingData => {
    try {
        const adminWeddings = JSON.parse(
            window.localStorage.getItem(mockAdminWeddingsStorageKey) ?? '[]'
        ) as SampleWeddingData[];
        const adminWedding = adminWeddings.find((record) => record.wedding.slug === wedding.wedding.slug);
        if (!adminWedding) return wedding;

        return {
            ...wedding,
            wedding: {
                ...wedding.wedding,
                packageType: adminWedding.wedding.packageType,
                status: adminWedding.wedding.status,
                paymentStatus: adminWedding.wedding.paymentStatus ?? wedding.wedding.paymentStatus,
            },
        };
    } catch {
        return wedding;
    }
};

const guestCsvBaseHeaders = ['guestName', 'phone', 'familySize', 'category'];
const guestCsvMetadataHeaders = ['inviteCode', 'inviteLink'];
const guestCsvLegacyHeaders = ['invitedCount'];
const invitedCsvValues = new Set(['yes', 'y', 'true', '1']);
const notInvitedCsvValues = new Set(['no', 'n', 'false', '0']);
const guestPageSizeOptions = [25, 50, 100] as const;

const normalizeInvitedCount = (value: unknown) => (
    Math.max(1, Math.floor(Number(value) || 1))
);


const getGuestCapacityError = (wedding: SampleWeddingData) => {
    const guestRecordLimit = wedding.wedding.guestRecordLimit ?? DEFAULT_GUEST_RECORD_LIMIT;
    const inviteeLimit = wedding.wedding.inviteeLimit ?? DEFAULT_INVITEE_LIMIT;
    const totalPeople = wedding.rsvp.guests.reduce((total, guest) => total + normalizeInvitedCount(guest.invitedCount), 0);
    const oversizedGuest = wedding.rsvp.guests.find((guest) => normalizeInvitedCount(guest.invitedCount) > MAX_GUEST_FAMILY_SIZE);

    if (oversizedGuest) {
        return `${oversizedGuest.guestName || 'A guest entry'} has a Family Size above ${MAX_GUEST_FAMILY_SIZE}. Split larger groups into separate guest entries.`;
    }
    if (wedding.rsvp.guests.length > guestRecordLimit) {
        return `This wedding supports up to ${guestRecordLimit.toLocaleString()} guest entries. Remove extra entries or ask Shaadi Nyota to increase the limit.`;
    }
    if (totalPeople > inviteeLimit) {
        return `This wedding supports up to ${inviteeLimit.toLocaleString()} people. Reduce Family Size values or ask Shaadi Nyota to increase the limit.`;
    }

    return '';
};


const getGuestEventInvitedCount = (guest: WeddingGuest, eventId: string) => (
    normalizeInvitedCount(guest.invitedEventCounts?.[eventId] ?? guest.invitedCount)
);

const getConfirmedRsvpCount = (attendingCount: unknown, invitedCount: number) => (
    Math.min(normalizeInvitedCount(attendingCount ?? invitedCount), invitedCount)
);

const getGuestRsvpStatusLabel = (
    status: string,
    attendingCount: unknown,
    invitedCount: number,
) => {
    if (status !== 'yes') {
        return rsvpStatusLabels[status] ?? 'Pending';
    }

    const normalizedInvitedCount = normalizeInvitedCount(invitedCount);
    const normalizedAttendingCount = getConfirmedRsvpCount(attendingCount, normalizedInvitedCount);

    return normalizedAttendingCount === normalizedInvitedCount
        ? `Yes (${normalizedAttendingCount})`
        : `Partial Yes (${normalizedAttendingCount})`;
};

const getGuestEventInviteScope = (guest: WeddingGuest, eventId: string) => (
    getGuestEventInviteeCountDisplayMode(guest, eventId)
);

const getGuestReadinessChecks = (guest: WeddingGuest) => {
    const familySize = normalizeInvitedCount(guest.invitedCount);
    const phoneValidation = validateGuestPhone(guest.phone);
    const invalidInviteeCount = guest.invitedEventIds.some((eventId) => {
        const count = getGuestEventInvitedCount(guest, eventId);
        return count < 1 || count > familySize;
    });

    return {
        missingName: !guest.guestName.trim(),
        invalidPhone: Boolean(phoneValidation.error),
        phoneError: phoneValidation.error,
        noEvents: guest.invitedEventIds.length === 0,
        invalidInviteeCount,
    };
};

const normalizeCsvHeader = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const inviteeCountHeader = (eventName: string) => `${eventName} Invitees`;

const csvEscape = (value: string | number) => {
    const text = String(value ?? '');
    const spreadsheetSafeText = /^[=+\-@]/.test(text.trimStart()) ? `'${text}` : text;
    return /[",\r\n]/.test(spreadsheetSafeText) ? `"${spreadsheetSafeText.replace(/"/g, '""')}"` : spreadsheetSafeText;
};

const parseCsv = (text: string): ParsedCsvResult => {
    const sourceText = text.replace(/^\uFEFF/, '');
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let inQuotes = false;

    for (let index = 0; index < sourceText.length; index += 1) {
        const char = sourceText[index];
        const nextChar = sourceText[index + 1];

        if (char === '"' && inQuotes && nextChar === '"') {
            field += '"';
            index += 1;
        } else if (char === '"') {
            inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
            row.push(field);
            field = '';
        } else if ((char === '\n' || char === '\r') && !inQuotes) {
            if (char === '\r' && nextChar === '\n') index += 1;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else {
            field += char;
        }
    }

    if (field || row.length) {
        row.push(field);
        rows.push(row);
    }

    if (inQuotes) {
        return { rows: [], error: 'The CSV contains an unclosed quoted value. Export it again and retry.' };
    }

    return {
        rows: rows.filter((csvRow) => csvRow.some((cell) => cell.trim())),
        error: '',
    };
};

const downloadCsv = (filename: string, rows: Array<Array<string | number>>) => {
    const csvText = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.URL.revokeObjectURL(url);
};

const createUniqueInviteCode = (existingCodes: Set<string>) => {
    let code = Math.random().toString(36).slice(2, 8);
    while (existingCodes.has(code)) {
        code = Math.random().toString(36).slice(2, 8);
    }
    existingCodes.add(code);
    return code;
};

const normalizeWedding = (wedding: SampleWeddingData): SampleWeddingData => {
    const defaults = cloneWedding(dashboardBaseWedding);
    const mergedCouple = {
        ...defaults.couple,
        ...wedding.couple,
    };
    const defaultEventMedia = defaults.events[0];
    const normalizedEvents: WeddingEvent[] = Array.isArray(wedding.events)
        ? wedding.events.map((event, index) => {
            const fallbackEvent = defaults.events[index] ?? defaultEventMedia;
            const eventTextStyle: WeddingEvent['eventTextStyle'] = event.eventTextStyle === 'light' || event.eventTextStyle === 'dark' ? event.eventTextStyle : 'auto';
            const eventTextPosition = normalizeEventTextPositionOption(event.eventTextPosition);
            return {
                ...fallbackEvent,
                ...event,
                typography: normalizeSectionTypography(event.typography),
                eventKey: event.eventKey ?? '',
                eventVisualKey: event.eventVisualKey ?? '',
                eventTextStyle,
                eventTextPosition,
                eventAnimationKey: normalizeEventAnimationKey(event.eventAnimationKey),
                eventShowCalendar: event.eventShowCalendar !== false,
                eventShowInvitedCount: event.eventShowInvitedCount === true,
            };
        })
        : defaults.events;

    return {
        ...defaults,
        ...wedding,
        wedding: {
            ...defaults.wedding,
            ...wedding.wedding,
            status: wedding.wedding.status ?? defaults.wedding.status,
            paymentStatus: wedding.wedding.paymentStatus ?? defaults.wedding.paymentStatus,
        },
        hero: {
            ...defaults.hero,
            ...wedding.hero,
        },
        music: {
            ...defaults.music,
            ...wedding.music,
        },
        whatsapp: {
            ...defaults.whatsapp,
            ...wedding.whatsapp,
            inviteMessage: normalizeWhatsAppInviteMessage(wedding.whatsapp?.inviteMessage ?? defaultWhatsAppInviteMessage),
            reminderMessage: normalizeWhatsAppInviteMessage(wedding.whatsapp?.reminderMessage ?? defaultWhatsAppReminderMessage),
            previewTitle: wedding.whatsapp?.previewTitle ?? getDefaultWhatsAppPreviewTitle(mergedCouple.displayName),
            previewDescription: wedding.whatsapp?.previewDescription ?? getDefaultWhatsAppPreviewDescription(mergedCouple.displayName),
            previewImageSrc: wedding.whatsapp?.previewImageSrc ?? '',
        },
        couple: {
            ...mergedCouple,
            typography: normalizeSectionTypography(wedding.couple?.typography),
            introLine: wedding.couple?.introLine ?? '',
            storyTitle: wedding.couple?.storyTitle ?? '',
            storyText: wedding.couple?.storyText ?? '',
        },
        rsvp: {
            ...defaults.rsvp,
            ...wedding.rsvp,
            responseOptions: {
                ...defaults.rsvp.responseOptions,
                ...wedding.rsvp.responseOptions,
            },
            attendingCountEnabled: wedding.rsvp.attendingCountEnabled ?? defaults.rsvp.attendingCountEnabled,
            mealOptions: {
                ...defaults.rsvp.mealOptions,
                ...wedding.rsvp.mealOptions,
            },
            guests: (wedding.rsvp.guests ?? defaults.rsvp.guests).map((guest) => ({
                ...guest,
                invitedCount: normalizeInvitedCount(guest.invitedCount),
                invitedEventIds: guest.invitedEventIds ?? [],
                invitedEventCounts: guest.invitedEventCounts ?? {},
                invitedEventDisplayModes: guest.invitedEventDisplayModes ?? {},
            })),
        },
        closing: {
            ...defaults.closing,
            ...wedding.closing,
            typography: normalizeSectionTypography(wedding.closing?.typography),
        },
        events: normalizedEvents,
    };
};

const loadInitialWedding = () => {
    const savedDraft = window.localStorage.getItem(mockDashboardDraftStorageKey);
    if (!savedDraft) return applyAdminFields(cloneWedding(dashboardBaseWedding));

    try {
        const draft = normalizeWedding(JSON.parse(savedDraft) as SampleWeddingData);
        return hasRsvpAccess(draft) && draft.wedding.slug === defaultDashboardWeddingSlug
            ? applyAdminFields(draft)
            : applyAdminFields(cloneWedding(dashboardBaseWedding));
    } catch {
        window.localStorage.removeItem(mockDashboardDraftStorageKey);
        return applyAdminFields(cloneWedding(dashboardBaseWedding));
    }
};

const dashboardDraftStoragePrefix = 'shaadi-nyota-dashboard-draft';

const createDashboardDraftStorageKey = (mode: DashboardMode, weddingId?: string, slug?: string) => (
    `${dashboardDraftStoragePrefix}:${mode}:${weddingId || slug || 'fallback'}`
);

const dashboardTabIds = new Set<DashboardTab>([
    ...dashboardTabGroups.flatMap((group) => group.tabs.map((tab) => tab.id)), 'preview',
]);

const createDashboardActiveTabStorageKey = (draftStorageKey: string) => `${draftStorageKey}:active-tab`;
const createDashboardInvitationViewStorageKey = (draftStorageKey: string) => `${draftStorageKey}:invitation-view`;
const createDashboardScrollStorageKey = (draftStorageKey: string) => `${draftStorageKey}:scroll-y`;
const createEventVisualPickerStorageKey = (draftStorageKey: string) => `${draftStorageKey}:event-visual-picker`;

const readDashboardActiveTab = (storageKey: string): DashboardTab => {
    try {
        const storedTab = window.sessionStorage.getItem(storageKey);
        if (storedTab === 'open-invitations' || storedTab === 'whatsapp') return 'guests';
        return storedTab && dashboardTabIds.has(storedTab as DashboardTab) ? storedTab as DashboardTab : 'overview';
    } catch {
        return 'overview';
    }
};

const readDashboardInvitationView = (
    storageKey: string,
    activeTabStorageKey: string
): InvitationManagementView => {
    try {
        if (window.sessionStorage.getItem(activeTabStorageKey) === 'open-invitations') return 'open';
        const storedView = window.sessionStorage.getItem(storageKey);
        return invitationViews.find((view) => view.id === storedView)?.id ?? 'individual';
    } catch {
        return 'individual';
    }
};

const writeDashboardInvitationView = (storageKey: string, view: InvitationManagementView) => {
    try {
        window.sessionStorage.setItem(storageKey, view);
    } catch {
        // Session storage may be unavailable in restricted browser contexts.
    }
};

const writeDashboardActiveTab = (storageKey: string, tab: DashboardTab) => {
    try {
        window.sessionStorage.setItem(storageKey, tab);
    } catch {
        // Session storage may be unavailable in restricted browser contexts.
    }
};

type DashboardDraftSnapshot = {
    savedAt: string;
    wedding: SampleWeddingData;
    savedWebsite?: string;
    dirtyGuestIds?: string[];
};


const readDashboardDraft = (storageKey: string) => {
    try {
        const storedDraft = window.localStorage.getItem(storageKey);
        if (!storedDraft) return null;
        const parsed = JSON.parse(storedDraft) as DashboardDraftSnapshot | SampleWeddingData;
        if ('wedding' in parsed && 'savedAt' in parsed) {
            let savedWebsite = parsed.savedWebsite || undefined;
            try {
                if (savedWebsite && !Array.isArray(JSON.parse(savedWebsite)?.events)) savedWebsite = undefined;
            } catch {
                savedWebsite = undefined;
            }
            return { ...parsed, savedWebsite, wedding: normalizeWedding(parsed.wedding) };
        }
        return { wedding: normalizeWedding(parsed as SampleWeddingData) };
    } catch {
        // Leave an unreadable draft in browser storage for recovery.
        return null;
    }
};

const mergeAuthoritativeGuests = (
    draftGuests: WeddingGuest[],
    sourceGuests: WeddingGuest[],
    preserveDraftGuestIds?: ReadonlySet<string>
) => {
    const draftById = new Map(draftGuests.map((guest) => [guest.id, guest]));
    const sourceIds = new Set(sourceGuests.map((guest) => guest.id));
    const shouldPreserveDraft = (draftGuest: WeddingGuest, sourceGuest?: WeddingGuest) => (
        preserveDraftGuestIds
            ? preserveDraftGuestIds.has(draftGuest.id)
            : !sourceGuest || getGuestDraftSignature(draftGuest) !== getGuestDraftSignature(sourceGuest)
    );
    const draftOnlyGuests = draftGuests.filter((guest) => (
        !sourceIds.has(guest.id) && shouldPreserveDraft(guest)
    ));

    return [
        ...draftOnlyGuests.map(cloneGuestDraft),
        ...sourceGuests.map((sourceGuest) => {
            const draftGuest = draftById.get(sourceGuest.id);
            return cloneGuestDraft(
                draftGuest && shouldPreserveDraft(draftGuest, sourceGuest)
                    ? draftGuest
                    : sourceGuest
            );
        }),
    ];
};

type DashboardContentSection = keyof SampleWeddingData;
const dashboardContentSections: DashboardContentSection[] = [
    'wedding',
    'hero',
    'music',
    'whatsapp',
    'couple',
    'events',
    'rsvp',
    'closing',
];

const rebaseWeddingDraftOnAuthoritativeState = (
    draft: SampleWeddingData,
    source: SampleWeddingData,
    savedContentSignature: string,
    preserveDraftGuestIds: ReadonlySet<string>
) => {
    const savedSnapshot = JSON.parse(savedContentSignature) as SampleWeddingData;
    const draftSnapshot = JSON.parse(getWeddingContentDraftSignature(draft)) as SampleWeddingData;
    const draftCopy = cloneWedding(draft);
    const sourceCopy = cloneWedding(source);
    const useDraftSection = new Set(dashboardContentSections.filter((section) => (
        JSON.stringify(draftSnapshot[section]) !== JSON.stringify(savedSnapshot[section])
    )));

    const rebasedWedding = useDraftSection.has('wedding') ? draftCopy.wedding : sourceCopy.wedding;
    const rebasedRsvp = useDraftSection.has('rsvp') ? draftCopy.rsvp : sourceCopy.rsvp;
    const rebasedWhatsApp = { ...sourceCopy.whatsapp };
    for (const field of Object.keys(draftSnapshot.whatsapp) as Array<keyof SampleWeddingData['whatsapp']>) {
        if (draftSnapshot.whatsapp[field] !== savedSnapshot.whatsapp?.[field]) {
            rebasedWhatsApp[field] = draftCopy.whatsapp[field];
        }
    }

    return {
        wedding: {
            ...rebasedWedding,
            slug: sourceCopy.wedding.status === 'published' || sourceCopy.wedding.publishedAt ? sourceCopy.wedding.slug : rebasedWedding.slug,
            packageType: sourceCopy.wedding.packageType,
            paymentStatus: sourceCopy.wedding.paymentStatus,
            status: sourceCopy.wedding.status,
            guestRecordLimit: sourceCopy.wedding.guestRecordLimit,
            inviteeLimit: sourceCopy.wedding.inviteeLimit,
            updatedAt: sourceCopy.wedding.updatedAt,
            publishedAt: sourceCopy.wedding.publishedAt,
        },
        hero: useDraftSection.has('hero') ? draftCopy.hero : sourceCopy.hero,
        music: useDraftSection.has('music') ? draftCopy.music : sourceCopy.music,
        whatsapp: rebasedWhatsApp,
        couple: {
            ...(useDraftSection.has('couple') ? draftCopy.couple : sourceCopy.couple),
            typography: mergeSectionTypography(draftCopy.couple.typography, sourceCopy.couple.typography, savedSnapshot.couple.typography),
        },
        events: mergeDashboardEvents(
            draftCopy.events,
            sourceCopy.events,
            savedSnapshot.events,
            new Set(draftCopy.rsvp.guests
                .filter(guest => preserveDraftGuestIds.has(guest.id))
                .flatMap(guest => guest.invitedEventIds)),
        ),
        rsvp: {
            ...rebasedRsvp,
            guests: mergeAuthoritativeGuests(
                draftCopy.rsvp.guests,
                sourceCopy.rsvp.guests,
                preserveDraftGuestIds
            ),
        },
        closing: {
            ...(useDraftSection.has('closing') ? draftCopy.closing : sourceCopy.closing),
            typography: mergeSectionTypography(draftCopy.closing.typography, sourceCopy.closing.typography, savedSnapshot.closing.typography),
        },
    };
};

const restoreDashboardDraft = (
    snapshot: { wedding: SampleWeddingData; savedWebsite?: string; dirtyGuestIds?: string[] },
    initialWedding?: SampleWeddingData
) => {
    const draft = snapshot.wedding;
    if (!initialWedding) return draft;
    const source = normalizeWedding(initialWedding);
    const sourceById = new Map(source.rsvp.guests.map((guest) => [guest.id, guest]));
    const sourceByInviteCode = new Map(source.rsvp.guests.map((guest) => [guest.inviteCode, guest]));
    const storedDirtyIds = snapshot.dirtyGuestIds ? new Set(snapshot.dirtyGuestIds) : null;
    const dirtyIds = new Set(draft.rsvp.guests.filter((guest) => {
        if (storedDirtyIds && !storedDirtyIds.has(guest.id)) return false;
        const persistedGuest = sourceById.get(guest.id);
        if (!persistedGuest && isPersistedGuestMessageId(guest.id)) return false;
        const savedGuest = persistedGuest ?? sourceByInviteCode.get(guest.inviteCode);
        return !savedGuest || getGuestDraftSignature(guest) !== getGuestDraftSignature(savedGuest);
    }).map((guest) => guest.id));

    if (snapshot.savedWebsite) {
        return rebaseWeddingDraftOnAuthoritativeState(draft, source, snapshot.savedWebsite, dirtyIds);
    }

    return {
        ...draft,
        couple: { ...draft.couple, typography: draft.couple.typography ?? source.couple.typography },
        closing: { ...draft.closing, typography: draft.closing.typography ?? source.closing.typography },
        events: mergeDashboardEvents(draft.events, source.events),
        wedding: {
            ...draft.wedding,
            slug: source.wedding.status === 'published' || source.wedding.publishedAt ? source.wedding.slug : draft.wedding.slug,
            packageType: source.wedding.packageType,
            paymentStatus: source.wedding.paymentStatus,
            status: source.wedding.status,
            guestRecordLimit: source.wedding.guestRecordLimit,
            inviteeLimit: source.wedding.inviteeLimit,
            updatedAt: source.wedding.updatedAt,
            publishedAt: source.wedding.publishedAt,
        },
        rsvp: {
            ...draft.rsvp,
            guests: mergeAuthoritativeGuests(draft.rsvp.guests, source.rsvp.guests, dirtyIds),
        },
    };
};

const getWeddingMediaUsageLabels = (wedding: SampleWeddingData, imageSrc: string) => {
    const labels: string[] = [];
    if (wedding.hero.revealImageSrc === imageSrc) labels.push('Opening Reveal');
    if (wedding.couple.backgroundImageSrc === imageSrc) labels.push('Our Story');
    wedding.events.forEach((event) => {
        if ([event.eventVisualKey, event.foregroundImageSrc, event.backgroundImageSrc].includes(imageSrc)) {
            labels.push(event.eventName ? `Event: ${event.eventName}` : 'Events');
        }
    });
    if (wedding.rsvp.backgroundImageSrc === imageSrc) labels.push('RSVP');
    if (wedding.closing.backgroundImageSrc === imageSrc) labels.push('Closing background');
    if (wedding.closing.frameImageSrc === imageSrc) labels.push('Closing frame');
    if (wedding.closing.carouselImages.includes(imageSrc)) labels.push('Closing Gallery photos');
    if (wedding.whatsapp.previewImageSrc === imageSrc) labels.push('WhatsApp preview');
    return Array.from(new Set(labels));
};

const removeWeddingMediaReferences = (wedding: SampleWeddingData, imageSrc: string): SampleWeddingData => ({
    ...wedding,
    hero: {
        ...wedding.hero,
        revealImageSrc: wedding.hero.revealImageSrc === imageSrc ? '' : wedding.hero.revealImageSrc,
        skipRevealImage: wedding.hero.revealImageSrc === imageSrc ? true : wedding.hero.skipRevealImage,
    },
    couple: {
        ...wedding.couple,
        backgroundImageSrc: wedding.couple.backgroundImageSrc === imageSrc ? '' : wedding.couple.backgroundImageSrc,
    },
    events: wedding.events.map((event) => ({
        ...event,
        eventVisualKey: event.eventVisualKey === imageSrc ? '' : event.eventVisualKey,
        foregroundImageSrc: event.foregroundImageSrc === imageSrc ? '' : event.foregroundImageSrc,
        backgroundImageSrc: event.backgroundImageSrc === imageSrc ? '' : event.backgroundImageSrc,
    })),
    rsvp: {
        ...wedding.rsvp,
        backgroundImageSrc: wedding.rsvp.backgroundImageSrc === imageSrc ? '' : wedding.rsvp.backgroundImageSrc,
    },
    closing: {
        ...wedding.closing,
        backgroundImageSrc: wedding.closing.backgroundImageSrc === imageSrc ? '' : wedding.closing.backgroundImageSrc,
        frameImageSrc: wedding.closing.frameImageSrc === imageSrc ? '' : wedding.closing.frameImageSrc,
        carouselImages: wedding.closing.carouselImages.filter((src) => src !== imageSrc),
    },
    whatsapp: {
        ...wedding.whatsapp,
        previewImageSrc: wedding.whatsapp.previewImageSrc === imageSrc ? '' : wedding.whatsapp.previewImageSrc,
    },
});

const writeDashboardDraft = (storageKey: string, wedding: SampleWeddingData, savedWebsite: string, dirtyGuestIds: ReadonlySet<string>) => {
    const draft: DashboardDraftSnapshot = {
        savedAt: new Date().toISOString(),
        wedding,
        savedWebsite,
        dirtyGuestIds: [...dirtyGuestIds],
    };
    try {
        window.localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
        // Browser storage can be unavailable or full. Keep the on-screen draft
        // usable so the organizer can still save it directly to Supabase.
        console.warn('Could not back up the wedding draft in browser storage.');
    }
};

const clearDashboardDraft = (storageKey: string) => {
    try {
        window.localStorage.removeItem(storageKey);
    } catch {
        // Browser storage may be unavailable.
    }
};

const loadStoredRsvpResponses = () => {
    try {
        return JSON.parse(window.localStorage.getItem(mockRsvpResponsesStorageKey) ?? '[]') as StoredRsvpResponse[];
    } catch {
        window.localStorage.removeItem(mockRsvpResponsesStorageKey);
        return [];
    }
};

const getMockGuestMessageHistoryStorageKey = (weddingSlug: string) => (
    `shaadiNyotaGuestMessageHistory:${weddingSlug}`
);

const loadStoredGuestMessageHistory = (weddingSlug: string) => {
    const storageKey = getMockGuestMessageHistoryStorageKey(weddingSlug);
    try {
        return JSON.parse(window.localStorage.getItem(storageKey) ?? '[]') as GuestMessageHistoryEntry[];
    } catch {
        window.localStorage.removeItem(storageKey);
        return [];
    }
};

const persistStoredGuestMessageHistory = (storageScope: string, entries: GuestMessageHistoryEntry[]) => {
    window.localStorage.setItem(getMockGuestMessageHistoryStorageKey(storageScope), JSON.stringify(entries));
};

export default function Dashboard({
    authNotice,
    initialWedding,
    supabaseWeddingId,
    title = 'Couple Dashboard',
    mode = 'couple',
}: {
    authNotice?: string;
    initialWedding?: SampleWeddingData;
    supabaseWeddingId?: string;
    title?: string;
    mode?: DashboardMode;
}) {
    const { user, session, isConfigured, signOut } = useAuth();
    const authenticatedDataClient = useMemo(
        () => createAuthenticatedDataClient(session?.access_token ?? ''),
        [session?.access_token]
    );
    const dashboardDraftStorageKey = supabaseWeddingId
        ? createDashboardDraftStorageKey(mode, supabaseWeddingId, initialWedding?.wedding.slug)
        : mockDashboardDraftStorageKey;
    const dashboardActiveTabStorageKey = createDashboardActiveTabStorageKey(dashboardDraftStorageKey);
    const dashboardInvitationViewStorageKey = createDashboardInvitationViewStorageKey(dashboardDraftStorageKey);
    const dashboardScrollStorageKey = createDashboardScrollStorageKey(dashboardDraftStorageKey);
    const eventVisualPickerStorageKey = createEventVisualPickerStorageKey(dashboardDraftStorageKey);
    const storedDashboardDraft = supabaseWeddingId ? readDashboardDraft(dashboardDraftStorageKey) : null;
    const restoredDashboardDraft = storedDashboardDraft
        ? restoreDashboardDraft(storedDashboardDraft, initialWedding)
        : null;
    const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
        const requested = new URLSearchParams(window.location.search).get('section');
        return requested === 'rsvp' || requested === 'guests' || requested === 'whatsapp-templates'
            ? requested : readDashboardActiveTab(dashboardActiveTabStorageKey);
    });
    const [invitationManagementView, setInvitationManagementView] = useState<InvitationManagementView>(() => (
        readDashboardInvitationView(dashboardInvitationViewStorageKey, dashboardActiveTabStorageKey)
    ));
    const [weddingData, setWeddingData] = useState<SampleWeddingData>(() => (
        restoredDashboardDraft ?? (initialWedding ? normalizeWedding(initialWedding) : loadInitialWedding())
    ));
    const persistedWeddingBaseline = initialWedding
        ? normalizeWedding(initialWedding)
        : weddingData;
    const persistedGuestBaseline = persistedWeddingBaseline.rsvp.guests;
    const persistedGuestBaselineById = new Map(persistedGuestBaseline.map((guest) => [guest.id, guest]));
    const restoredDirtyGuestIds = restoredDashboardDraft
        ? weddingData.rsvp.guests
            .filter((guest) => {
                const baselineGuest = persistedGuestBaselineById.get(guest.id);
                return !baselineGuest || getGuestDraftSignature(guest) !== getGuestDraftSignature(baselineGuest);
            })
            .map((guest) => guest.id)
        : [];
    const restoredHasUnsavedChanges = restoredDirtyGuestIds.length > 0 || Boolean(
        restoredDashboardDraft
        && getWeddingContentDraftSignature(weddingData) !== getWeddingContentDraftSignature(persistedWeddingBaseline)
    );
    const guestMessageHistoryStorageScope = supabaseWeddingId ?? weddingData.wedding.slug;
    const [guestSearchQuery, setGuestSearchQuery] = useState('');
    const [guestCategoryFilter, setGuestCategoryFilter] = useState('all');
    const [guestWhatsAppFilter, setGuestWhatsAppFilter] = useState<GuestWhatsAppFilter>('all');
    const [guestRsvpFilter, setGuestRsvpFilter] = useState<GuestRsvpFilter>('all');
    const [pendingRsvpEventId, setPendingRsvpEventId] = useState('');
    const [guestActivityFilter, setGuestActivityFilter] = useState<GuestActivityFilter>('all');
    const [guestReadinessFilter, setGuestReadinessFilter] = useState<GuestReadinessFilter>('all');
    const [guestPage, setGuestPage] = useState(1);
    const [guestPageSize, setGuestPageSize] = useState<(typeof guestPageSizeOptions)[number]>(25);
    const [isGuestImportOpen, setIsGuestImportOpen] = useState(false);
    const [guestImportMode, setGuestImportMode] = useState<CsvImportMode>('append');
    const [selectedGuestCsvFile, setSelectedGuestCsvFile] = useState<File | null>(null);
    const [guestCsvAnalysis, setGuestCsvAnalysis] = useState<GuestCsvAnalysis | null>(null);
    const [guestImportWarnings, setGuestImportWarnings] = useState<string[]>([]);
    const [isGuestCsvAnalyzing, setIsGuestCsvAnalyzing] = useState(false);
    const [isGuestCsvImporting, setIsGuestCsvImporting] = useState(false);
    const [guestCsvImportMessage, setGuestCsvImportMessage] = useState('');
    const guestCsvImportInFlightRef = useRef(false);
    const [closingImagePickerTarget, setClosingImagePickerTarget] = useState<number | 'add' | null>(null);
    const [isClosingImageUploading, setIsClosingImageUploading] = useState(false);
    const [expandedGuestId, setExpandedGuestId] = useState<string | null>(null);
    const [editingGuestField, setEditingGuestField] = useState<{ guestId: string } | null>(null);
    const [selectedGuestIds, setSelectedGuestIds] = useState<string[]>([]);
    const [rsvpResponses, setRsvpResponses] = useState<StoredRsvpResponse[]>(loadStoredRsvpResponses);
    const [isRsvpLoading, setIsRsvpLoading] = useState(Boolean(supabaseWeddingId));
    const [rsvpLoadFailed, setRsvpLoadFailed] = useState(false);
    const [rsvpLoadAttempt, setRsvpLoadAttempt] = useState(0);
    const [categoryReportEventId, setCategoryReportEventId] = useState('');
    const [guestMessageHistory, setGuestMessageHistory] = useState<GuestMessageHistoryEntry[]>([]);
    const recordingGuestMessages = useRef(new Set<string>());
    const [isGuestMessageHistoryLoading, setIsGuestMessageHistoryLoading] = useState(false);
    const [guestMessageHistoryError, setGuestMessageHistoryError] = useState('');
    const [guestMessageHistoryVersion, setGuestMessageHistoryVersion] = useState(0);
    const [weddingMedia, setWeddingMedia] = useState<WeddingMediaAsset[]>([]);
    const [pendingWeddingMediaDeletions, setPendingWeddingMediaDeletions] = useState<WeddingMediaAsset[]>([]);
    const [isWeddingMediaLoading, setIsWeddingMediaLoading] = useState(false);
    const [weddingMediaSetupRequired, setWeddingMediaSetupRequired] = useState(false);
    const [mediaUploadingSection, setMediaUploadingSection] = useState<WeddingMediaSection | ''>('');
    const [guestSaveStateById, setGuestSaveStateById] = useState<Record<string, GuestSaveState>>(() => (
        Object.fromEntries(restoredDirtyGuestIds.map((guestId) => [guestId, { phase: 'pending' as const }]))
    ));
    const [isSavingDashboard, setIsSavingDashboard] = useState(false);
    const [isRequestingVerification, setIsRequestingVerification] = useState(false);
    const paymentVerificationInFlight = useRef(false);
    const [isDeletingGuests, setIsDeletingGuests] = useState(false);
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(restoredHasUnsavedChanges);
    const [saveStatus, setSaveStatus] = useState('');
    const [saveError, setSaveError] = useState('');
    const [saveErrorDetail, setSaveErrorDetail] = useState('');
    const [previewError, setPreviewError] = useState('');
    const [previewRefreshNonce, setPreviewRefreshNonce] = useState(0);
    const [isPreviewRefreshing, setIsPreviewRefreshing] = useState(false);
    const weddingDataRef = useRef(weddingData);
    const guestSaveStateByIdRef = useRef(guestSaveStateById);
    const hasUnsavedChangesRef = useRef(restoredHasUnsavedChanges);
    const isSaveInFlightRef = useRef(false);
    const guestAutosaveVersionsRef = useRef(new Map<string, number>());
    const guestAutosaveAliasesRef = useRef(new Map<string, string>());
    const guestAutosaveInFlightRef = useRef(new Map<string, Promise<boolean>>());
    const guestSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
    const pendingGuestDeletionIds = useRef(new Set<string>());
    const guestAutosaveErrorsRef = useRef(new Map<string, string>());
    const dashboardDraftWriteTimerRef = useRef<number | null>(null);
    const dirtyGuestIdsRef = useRef(new Set(restoredDirtyGuestIds));
    const savedGuestSnapshotsRef = useRef(new Map(persistedGuestBaseline.map((guest) => [guest.id, cloneGuestDraft(guest)])));
    const savedWeddingContentSignatureRef = useRef(getWeddingContentDraftSignature(persistedWeddingBaseline));
    const resetGuestSaveTracking = (persistedGuests: WeddingGuest[], dirtyGuestIds: string[] = []) => {
        const dirtyIds = new Set(dirtyGuestIds);
        savedGuestSnapshotsRef.current = new Map(persistedGuests.map((guest) => [guest.id, cloneGuestDraft(guest)]));
        dirtyGuestIdsRef.current = dirtyIds;
        guestAutosaveAliasesRef.current.clear();
        guestAutosaveVersionsRef.current.clear();
        guestAutosaveErrorsRef.current.clear();
        setGuestSaveStateById(Object.fromEntries(
            dirtyGuestIds.map((guestId) => [guestId, { phase: 'pending' as const }])
        ));
    };
    const activeDraftStorageKeyRef = useRef(dashboardDraftStorageKey);
    const activeTabStorageKeyRef = useRef(dashboardActiveTabStorageKey);
    const invitationViewStorageKeyRef = useRef(dashboardInvitationViewStorageKey);
    const isAdminMode = mode === 'admin';
    const visibleStoryImageOptions = storyImageOptions.filter((option) => isAdminMode || option.visibility !== 'admin');
    const usedWeddingMediaSources = useMemo(() => new Set([
        weddingData.hero.revealImageSrc,
        weddingData.couple.backgroundImageSrc,
        ...weddingData.events.flatMap((event) => [event.eventVisualKey, event.foregroundImageSrc, event.backgroundImageSrc]),
        weddingData.rsvp.backgroundImageSrc,
        weddingData.closing.backgroundImageSrc,
        weddingData.closing.frameImageSrc,
        ...weddingData.closing.carouselImages,
        weddingData.whatsapp.previewImageSrc,
    ].filter((value): value is string => Boolean(value))), [weddingData]);
    const isWeddingMediaInUse = (asset: WeddingMediaAsset) => usedWeddingMediaSources.has(asset.publicUrl);
    const pendingWeddingMediaDeletionIds = useMemo(
        () => new Set(pendingWeddingMediaDeletions.map((asset) => asset.id)),
        [pendingWeddingMediaDeletions]
    );
    const hasDashboardGuestAccess = isAdminMode || canManageGuests(weddingData);
    const dashboardAccessToken = session?.access_token;
    const paddle = useLivePaddlePayment(supabaseWeddingId, dashboardAccessToken);
    const onlineBilling = Boolean(paddle.data?.purchase || paddle.data?.upgrade);
    const applyPaddleControls = useEffectEvent((controls: WeddingControls) => {
        const current = weddingDataRef.current;
        const protectedAddress = controls.status === 'published' || Boolean(controls.publishedAt);
        const slug = protectedAddress ? controls.slug : current.wedding.slug;
        if (current.wedding.packageType === controls.packageType && current.wedding.paymentStatus === controls.paymentStatus
            && current.wedding.status === controls.status && (current.wedding.publishedAt ?? null) === controls.publishedAt
            && current.wedding.slug === slug) return;
        const saved = JSON.parse(savedWeddingContentSignatureRef.current) as SampleWeddingData;
        saved.wedding.packageType = controls.packageType;
        if (protectedAddress) saved.wedding.slug = controls.slug;
        savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(saved);
        const next = { ...current, wedding: { ...current.wedding, slug, packageType: controls.packageType,
            paymentStatus: controls.paymentStatus, status: controls.status, publishedAt: controls.publishedAt ?? undefined } };
        weddingDataRef.current = next;
        setWeddingData(next);
        syncDashboardDirtyState();
    });
    useEffect(() => {
        if (paddle.data) {
            applyPaddleControls(paddle.data.wedding);
        }
    }, [paddle.data]);
    const dashboardWhatsApp = useDashboardWhatsApp(
        activeTab === 'guests' && hasDashboardGuestAccess ? supabaseWeddingId : undefined,
        dashboardAccessToken,
    );
    const dashboardInvites = dashboardWhatsApp.state?.invites;
    const dashboardInviteStatuses = useMemo(() => new Map(dashboardInvites?.map((invite) => [invite.guestId, invite])), [dashboardInvites]);
    const dashboardReminders = dashboardWhatsApp.state?.reminders;
    const dashboardReminderStatuses = useMemo(() => new Map(dashboardReminders?.map((reminder) => [reminder.guestId, reminder])), [dashboardReminders]);
    const hasDashboardRsvpAccess = isAdminMode || canViewRsvpDashboard(weddingData);
    const showPlanUpgrade = !isAdminMode && canUpgradePlan(weddingData);
    const weddingWebsiteUrl = `${window.location.origin}/${weddingData.wedding.slug}`;
    const websiteActivationState = getWebsiteActivationState(weddingData.wedding);
    const isWeddingWebsiteLive = websiteActivationState === 'live';
    const websiteAddressLocked = weddingData.wedding.status === 'published' || Boolean(weddingData.wedding.publishedAt);
    const sharingIssue = isWeddingWebsiteLive ? '' : 'Publish your website before sharing invitations.';
    const paymentWhatsAppContext: PaymentWhatsAppContext = {
        email: user?.email,
        slug: weddingData.wedding.slug,
        websiteUrl: weddingWebsiteUrl,
        brideName: weddingData.couple.brideName,
        groomName: weddingData.couple.groomName,
        coupleDisplayName: weddingData.couple.displayName,
        packageType: weddingData.wedding.packageType,
    };
    const showTechnicalSaveDetail = Boolean(saveErrorDetail);
    const adminRlsHint = ' Admin access requires RLS policies allowing admins to read and update weddings, events, guests, guest_event_invites, and RSVP responses.';

    useEffect(() => {
        document.title = `${title} | Shaadi Nyota`;
        const previousBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'auto';

        return () => {
            document.body.style.overflow = previousBodyOverflow;
        };
    }, [title]);

    useEffect(() => {
        weddingDataRef.current = weddingData;
    }, [weddingData]);

    useEffect(() => {
        guestSaveStateByIdRef.current = guestSaveStateById;
    }, [guestSaveStateById]);

    useEffect(() => {
        const debugWindow = window as ShaadiNyotaDebugWindow;
        const debugApi = debugWindow.shaadiNyotaDebug ?? {};
        const previousUnsavedChanges = debugApi.unsavedChanges;

        const showUnsavedChanges = () => {
            const currentWebsiteSnapshot = JSON.parse(
                getWeddingContentDraftSignature(weddingDataRef.current)
            ) as unknown;
            const savedWebsiteSnapshot = JSON.parse(savedWeddingContentSignatureRef.current) as unknown;
            const websiteChanges = collectUnsavedValueChanges(
                savedWebsiteSnapshot,
                currentWebsiteSnapshot,
            );
            const dirtyGuestIds = Array.from(dirtyGuestIdsRef.current);
            const currentGuests = weddingDataRef.current.rsvp.guests;
            const reportedGuestIds = new Set<string>();
            const guestChanges: DashboardUnsavedGuestChange[] = [];

            dirtyGuestIds.forEach((dirtyId) => {
                const resolvedId = guestAutosaveAliasesRef.current.get(dirtyId) ?? dirtyId;
                if (reportedGuestIds.has(resolvedId)) return;
                reportedGuestIds.add(resolvedId);

                const currentGuest = currentGuests.find((guest) => (
                    guest.id === resolvedId || guest.id === dirtyId
                ));
                const savedGuest = savedGuestSnapshotsRef.current.get(resolvedId)
                    ?? savedGuestSnapshotsRef.current.get(dirtyId);
                const saveState = guestSaveStateByIdRef.current[resolvedId]
                    ?? guestSaveStateByIdRef.current[dirtyId];
                const changes = collectUnsavedValueChanges(
                    savedGuest ? JSON.parse(getGuestDraftSignature(savedGuest)) as unknown : undefined,
                    currentGuest ? JSON.parse(getGuestDraftSignature(currentGuest)) as unknown : undefined,
                );
                const note = !currentGuest
                    ? 'Tracked as dirty, but the guest is no longer present in the current draft.'
                    : !savedGuest
                        ? 'New guest with no saved snapshot.'
                        : changes.length === 0
                            ? 'Tracked as dirty, but the saved and current editable fields match.'
                            : `${changes.length} editable field change${changes.length === 1 ? '' : 's'}.`;

                guestChanges.push({
                    dirtyId,
                    resolvedId,
                    guestName: currentGuest?.guestName || savedGuest?.guestName || '(guest not found)',
                    saveState: saveState?.phase ?? 'untracked',
                    saveMessage: saveState?.message,
                    changes,
                    note,
                });
            });

            const report: DashboardUnsavedChangesReport = {
                hasUnsavedChanges: hasUnsavedChangesRef.current,
                websiteChanges,
                guestChanges,
                dirtyGuestIds,
            };

            console.group('[Shaadi Nyota] Unsaved changes');
            console.table([{
                bannerActive: report.hasUnsavedChanges,
                websiteFields: report.websiteChanges.length,
                dirtyGuests: report.guestChanges.length,
                trackedDirtyIds: report.dirtyGuestIds.length,
            }]);

            if (report.websiteChanges.length > 0) {
                console.group(`Website changes (${report.websiteChanges.length})`);
                console.table(report.websiteChanges);
                console.groupEnd();
            } else {
                console.info('Website changes: none');
            }

            if (report.guestChanges.length > 0) {
                console.group(`Guest changes (${report.guestChanges.length})`);
                console.table(report.guestChanges.map((guest) => ({
                    guest: guest.guestName,
                    dirtyId: guest.dirtyId,
                    resolvedId: guest.resolvedId,
                    saveState: guest.saveState,
                    changedFields: guest.changes.length,
                    note: guest.note,
                    saveMessage: guest.saveMessage ?? '',
                })));
                report.guestChanges.forEach((guest) => {
                    if (guest.changes.length === 0) return;
                    console.group(`${guest.guestName} (${guest.resolvedId})`);
                    console.table(guest.changes);
                    console.groupEnd();
                });
                console.groupEnd();
            } else {
                console.info('Guest changes: none');
            }

            if (
                report.hasUnsavedChanges
                && report.websiteChanges.length === 0
                && report.guestChanges.every((guest) => guest.changes.length === 0)
            ) {
                console.warn('The unsaved banner is active, but no saved/current field differences were found. Check the tracked dirty guest entries above.');
            }
            console.log('Full report:', report);
            console.groupEnd();
            return report;
        };

        debugApi.unsavedChanges = showUnsavedChanges;
        debugWindow.shaadiNyotaDebug = debugApi;
        console.info('Shaadi Nyota diagnostics ready: run window.shaadiNyotaDebug.unsavedChanges() to inspect unsaved changes.');

        return () => {
            if (debugApi.unsavedChanges !== showUnsavedChanges) return;
            if (previousUnsavedChanges) debugApi.unsavedChanges = previousUnsavedChanges;
            else delete debugApi.unsavedChanges;
            if (Object.keys(debugApi).length === 0 && debugWindow.shaadiNyotaDebug === debugApi) {
                delete debugWindow.shaadiNyotaDebug;
            }
        };
    }, []);

    useEffect(() => () => {
        guestAutosaveErrorsRef.current.clear();
        if (dashboardDraftWriteTimerRef.current !== null) {
            window.clearTimeout(dashboardDraftWriteTimerRef.current);
            dashboardDraftWriteTimerRef.current = null;
        }
    }, []);

    useEffect(() => {
        if (activeTabStorageKeyRef.current === dashboardActiveTabStorageKey) return;
        activeTabStorageKeyRef.current = dashboardActiveTabStorageKey;
        setActiveTab(readDashboardActiveTab(dashboardActiveTabStorageKey));
    }, [dashboardActiveTabStorageKey]);

    useEffect(() => {
        if (invitationViewStorageKeyRef.current === dashboardInvitationViewStorageKey) return;
        invitationViewStorageKeyRef.current = dashboardInvitationViewStorageKey;
        setInvitationManagementView(readDashboardInvitationView(
            dashboardInvitationViewStorageKey,
            dashboardActiveTabStorageKey
        ));
    }, [dashboardActiveTabStorageKey, dashboardInvitationViewStorageKey]);

    useEffect(() => {
        let restoreFrame = 0;
        let settleFrame = 0;
        let persistFrame = 0;

        const persistScrollPosition = () => {
            try {
                window.sessionStorage.setItem(dashboardScrollStorageKey, String(window.scrollY));
            } catch {
                // Session storage may be unavailable in restricted browser contexts.
            }
        };
        const queueScrollPositionPersist = () => {
            if (persistFrame) return;
            persistFrame = window.requestAnimationFrame(() => {
                persistFrame = 0;
                persistScrollPosition();
            });
        };
        const restoreScrollPosition = () => {
            try {
                const storedScrollY = Number(window.sessionStorage.getItem(dashboardScrollStorageKey));
                if (!Number.isFinite(storedScrollY) || storedScrollY <= 0) return;
                restoreFrame = window.requestAnimationFrame(() => {
                    settleFrame = window.requestAnimationFrame(() => {
                        window.scrollTo({ top: storedScrollY, behavior: 'auto' });
                    });
                });
            } catch {
                // Keep the default scroll position when session storage is unavailable.
            }
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') persistScrollPosition();
        };

        restoreScrollPosition();
        window.addEventListener('scroll', queueScrollPositionPersist, { passive: true });
        window.addEventListener('pagehide', persistScrollPosition);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            persistScrollPosition();
            if (restoreFrame) window.cancelAnimationFrame(restoreFrame);
            if (settleFrame) window.cancelAnimationFrame(settleFrame);
            if (persistFrame) window.cancelAnimationFrame(persistFrame);
            window.removeEventListener('scroll', queueScrollPositionPersist);
            window.removeEventListener('pagehide', persistScrollPosition);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [dashboardScrollStorageKey]);

    useEffect(() => {
        const backUpDraft = () => {
            if (!supabaseWeddingId || !hasUnsavedChangesRef.current) return;
            writeDashboardDraft(dashboardDraftStorageKey, weddingDataRef.current,
                savedWeddingContentSignatureRef.current, dirtyGuestIdsRef.current);
        };
        const warnBeforeUnload = (event: BeforeUnloadEvent) => {
            if (!hasUnsavedChangesRef.current) return;
            backUpDraft();
            event.preventDefault();
            event.returnValue = '';
        };
        const persistWhenHidden = () => {
            if (document.visibilityState === 'hidden') backUpDraft();
        };

        window.addEventListener('beforeunload', warnBeforeUnload);
        window.addEventListener('pagehide', backUpDraft);
        document.addEventListener('visibilitychange', persistWhenHidden);
        return () => {
            window.removeEventListener('beforeunload', warnBeforeUnload);
            window.removeEventListener('pagehide', backUpDraft);
            document.removeEventListener('visibilitychange', persistWhenHidden);
        };
    }, [dashboardDraftStorageKey, supabaseWeddingId]);

    useEffect(() => {
        let cancelled = false;

        const refreshWeddingMedia = async () => {
            await Promise.resolve();
            if (cancelled) return;

            if (!supabaseWeddingId) {
                setWeddingMedia([]);
                setWeddingMediaSetupRequired(false);
                return;
            }

            setIsWeddingMediaLoading(true);
            const result = await loadWeddingMedia(supabaseWeddingId);
            if (cancelled) return;

            setIsWeddingMediaLoading(false);
            setWeddingMedia(result.assets);
            setPendingWeddingMediaDeletions([]);
            setWeddingMediaSetupRequired(result.setupRequired);
            if (result.error && !result.setupRequired) {
                setSaveError(result.error);
            }
        };

        void refreshWeddingMedia();
        return () => {
            cancelled = true;
        };
    }, [supabaseWeddingId]);

    // Merge fresh server activity into the roster without replacing unsaved
    // website content, edits in progress, or the guest-save version baseline.
    const getActivityRefreshRoster = useEffectEvent(() => {
        if (editingGuestField || isSaveInFlightRef.current || guestCsvImportInFlightRef.current
            || pendingGuestDeletionIds.current.size || guestAutosaveInFlightRef.current.size) return null;
        return weddingDataRef.current.rsvp.guests;
    });

    const applyActivityRefresh = useEffectEvent((startingRoster: WeddingGuest[], guests: WeddingGuest[], responses: StoredRsvpResponse[]) => {
        if (weddingDataRef.current.rsvp.guests !== startingRoster || editingGuestField
            || isSaveInFlightRef.current || guestCsvImportInFlightRef.current
            || pendingGuestDeletionIds.current.size || guestAutosaveInFlightRef.current.size) return false;
        const current = weddingDataRef.current;
        const dirtyIds = dirtyGuestIdsRef.current;
        const merged = mergeAuthoritativeGuests(current.rsvp.guests, guests, dirtyIds);
        const savedSnapshots = savedGuestSnapshotsRef.current;
        for (const id of savedSnapshots.keys()) {
            if (!dirtyIds.has(id)) savedSnapshots.delete(id);
        }
        for (const guest of guests) {
            if (!dirtyIds.has(guest.id)) savedSnapshots.set(guest.id, cloneGuestDraft(guest));
        }
        if (JSON.stringify(merged) !== JSON.stringify(current.rsvp.guests)) {
            const next = { ...current, rsvp: { ...current.rsvp, guests: merged } };
            weddingDataRef.current = next;
            setWeddingData(next);
            syncDashboardDirtyState();
        }
        setRsvpResponses(responses);
        return true;
    });

    useEffect(() => {
        if ((activeTab !== 'guests' && activeTab !== 'rsvp') || !hasDashboardRsvpAccess) return;
        if (!supabaseWeddingId) {
            setRsvpResponses(loadStoredRsvpResponses());
            setIsRsvpLoading(false);
            return;
        }

        let cancelled = false;
        let inFlight = false;
        const request = new AbortController();
        const refresh = async (showLoading = false) => {
            if (cancelled || inFlight || document.visibilityState === 'hidden') return;
            const startingRoster = getActivityRefreshRoster();
            if (!startingRoster) {
                setIsRsvpLoading(false);
                return;
            }
            inFlight = true;
            if (showLoading) setIsRsvpLoading(true);
            try {
                const options = { signal: request.signal, client: authenticatedDataClient ?? undefined };
                const guestResult = await loadSupabaseWeddingGuests(supabaseWeddingId, options);
                if (guestResult.error) throw Error(guestResult.error);
                const result = await loadSupabaseRsvpResponses(supabaseWeddingId, weddingData.wedding.slug, guestResult.guests, options);
                if (result.error) throw Error(result.error);
                if (!cancelled && applyActivityRefresh(startingRoster, guestResult.guests, result.responses)) {
                    setRsvpLoadFailed(false);
                }
            } catch (error) {
                if (!cancelled) {
                    setRsvpLoadFailed(true);
                    console.warn('Could not refresh RSVP activity', error);
                }
            } finally {
                inFlight = false;
                if (!cancelled) setIsRsvpLoading(false);
            }
        };
        const refreshWhenVisible = () => {
            if (document.visibilityState === 'visible') void refresh();
        };
        void refresh(true);
        const timer = window.setInterval(refreshWhenVisible, 30000);
        window.addEventListener('focus', refreshWhenVisible);
        document.addEventListener('visibilitychange', refreshWhenVisible);
        return () => {
            cancelled = true;
            request.abort();
            window.clearInterval(timer);
            window.removeEventListener('focus', refreshWhenVisible);
            document.removeEventListener('visibilitychange', refreshWhenVisible);
        };
    }, [activeTab, hasDashboardRsvpAccess, rsvpLoadAttempt, supabaseWeddingId, weddingData.wedding.slug, authenticatedDataClient]);

    useEffect(() => {
        if (activeTab !== 'guests' || !hasDashboardGuestAccess) return;

        let cancelled = false;
        const cachedHistory = loadStoredGuestMessageHistory(guestMessageHistoryStorageScope);
        setGuestMessageHistory(cachedHistory);
        setIsGuestMessageHistoryLoading(Boolean(supabaseWeddingId));
        setGuestMessageHistoryError('');

        if (supabaseWeddingId) {
            loadGuestMessageHistory(supabaseWeddingId).then((result) => {
                if (cancelled) return;
                setIsGuestMessageHistoryLoading(false);
                if (result.error) {
                    setGuestMessageHistoryError('Could not update manually recorded invitations. Try refreshing.');
                    setSaveError(result.error);
                    setSaveErrorDetail(result.detail);
                    return;
                }
                setGuestMessageHistory(result.entries);
                persistStoredGuestMessageHistory(guestMessageHistoryStorageScope, result.entries);
            });
        }

        return () => {
            cancelled = true;
        };
    }, [activeTab, guestMessageHistoryStorageScope, guestMessageHistoryVersion, hasDashboardGuestAccess, supabaseWeddingId]);
    useEffect(() => {
        setSelectedGuestIds((current) => current.filter((id) => (
            weddingData.rsvp.guests.some((guest) => guest.id === id)
        )));
    }, [weddingData.rsvp.guests]);

    useEffect(() => {
        if (initialWedding) {
            const draftScopeChanged = activeDraftStorageKeyRef.current !== dashboardDraftStorageKey;
            activeDraftStorageKeyRef.current = dashboardDraftStorageKey;
            if (!draftScopeChanged && hasUnsavedChangesRef.current) return;
            const restoredDraft = supabaseWeddingId ? readDashboardDraft(dashboardDraftStorageKey) : null;
            if (restoredDraft) {
                const nextDraft = restoreDashboardDraft(restoredDraft, initialWedding);
                const baselineWedding = normalizeWedding(initialWedding);
                savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(baselineWedding);
                const baselineGuests = baselineWedding.rsvp.guests;
                const baselineById = new Map(baselineGuests.map((guest) => [guest.id, guest]));
                const dirtyGuestIds = nextDraft.rsvp.guests
                    .filter((guest) => {
                        const baselineGuest = baselineById.get(guest.id);
                        return !baselineGuest || getGuestDraftSignature(guest) !== getGuestDraftSignature(baselineGuest);
                    })
                    .map((guest) => guest.id);
                resetGuestSaveTracking(baselineGuests, dirtyGuestIds);
                setWeddingData(nextDraft);
                weddingDataRef.current = nextDraft;
                const hasRestoredChanges = (
                    dirtyGuestIds.length > 0
                    || getWeddingContentDraftSignature(nextDraft) !== savedWeddingContentSignatureRef.current
                );
                setHasUnsavedChanges(hasRestoredChanges);
                hasUnsavedChangesRef.current = hasRestoredChanges;
                setSaveStatus(hasRestoredChanges ? 'Unsaved draft restored' : '');
                if (!hasRestoredChanges) clearDashboardDraft(dashboardDraftStorageKey);
                return;
            }
            const nextWedding = normalizeWedding(initialWedding);
            savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(nextWedding);
            setWeddingData(nextWedding);
            weddingDataRef.current = nextWedding;
            resetGuestSaveTracking(nextWedding.rsvp.guests);
            setHasUnsavedChanges(false);
            hasUnsavedChangesRef.current = false;
        }
    }, [dashboardDraftStorageKey, initialWedding, supabaseWeddingId]);

    const validation = useMemo(() => {
        return {
            slug: validateWeddingSlug(weddingData.wedding.slug),
            brideName: weddingData.couple.brideName.trim() ? '' : 'Bride name is required.',
            groomName: weddingData.couple.groomName.trim() ? '' : 'Groom name is required.',
            events: weddingData.events.map((event) => ({
                eventName: event.eventName.trim() ? '' : 'Event name is required.',
                date: event.date.trim() ? '' : 'Date is required.',
                startTime: event.startTime.trim() ? '' : 'Start time is required.',
                venueName: event.venueName.trim() ? '' : 'Venue name is required.',
            })),
            guests: weddingData.rsvp.guests.map((guest) => ({
                guestName: guest.guestName.trim() ? '' : 'Guest name is required.',
                phone: validateGuestPhone(guest.phone).error,
                invitedCount: guest.invitedCount < 1
                    ? 'Family size must be at least 1.'
                    : guest.invitedCount > MAX_GUEST_FAMILY_SIZE
                        ? 'Family size cannot exceed ' + MAX_GUEST_FAMILY_SIZE + '.'
                        : '',
                invitedEventIds: guest.invitedEventIds.length ? '' : 'Select at least one invited event.',
            })),
        };
    }, [weddingData]);

    const validationDetails = useMemo(() => {
        const details: string[] = [];
        if (validation.slug) details.push(`Website address: ${validation.slug}`);
        if (validation.brideName) details.push(`Couple details: ${validation.brideName}`);
        if (validation.groomName) details.push(`Couple details: ${validation.groomName}`);
        validation.events.forEach((eventValidation, index) => {
            const eventLabel = weddingData.events[index]?.eventName.trim() || `Event ${index + 1}`;
            if (eventValidation.eventName) details.push(`${eventLabel}: ${eventValidation.eventName}`);
            if (eventValidation.date) details.push(`${eventLabel}: ${eventValidation.date}`);
            if (eventValidation.startTime) details.push(`${eventLabel}: ${eventValidation.startTime}`);
            if (eventValidation.venueName) details.push(`${eventLabel}: ${eventValidation.venueName}`);
        });
        validation.guests.forEach((guestValidation, index) => {
            const guestLabel = weddingData.rsvp.guests[index]?.guestName.trim() || `Guest ${index + 1}`;
            if (guestValidation.guestName) details.push(`${guestLabel}: ${guestValidation.guestName}`);
            if (guestValidation.phone) details.push(`${guestLabel}: ${guestValidation.phone}`);
            if (guestValidation.invitedCount) details.push(`${guestLabel}: ${guestValidation.invitedCount}`);
            if (guestValidation.invitedEventIds) details.push(`${guestLabel}: ${guestValidation.invitedEventIds}`);
        });
        return details;
    }, [validation, weddingData.events, weddingData.rsvp.guests]);
    const validationCount = validationDetails.length;

    const previewKey = useMemo(() => `${previewRefreshNonce}:${JSON.stringify(weddingData)}`, [previewRefreshNonce, weddingData]);
    const previewGuest = useMemo<WeddingGuest>(() => ({
        id: 'dashboard-preview-guest',
        guestName: 'Preview Guest',
        phone: '',
        invitedCount: 1,
        category: 'Preview',
        inviteCode: 'preview',
        invitedEventIds: weddingData.events.map((event) => event.id),
        invitedEventCounts: Object.fromEntries(weddingData.events.map((event) => [event.id, 1])),
        mealPreference: '',
    }), [weddingData.events]);
    const guestSummary = useMemo(() => ({
        totalGuests: weddingData.rsvp.guests.length,
        totalPeople: weddingData.rsvp.guests.reduce((total, guest) => total + normalizeInvitedCount(guest.invitedCount), 0),
    }), [weddingData.rsvp.guests]);
    const categoryReportEvent = weddingData.events.find(({ id }) => id === categoryReportEventId);
    const rsvpAnalytics = useMemo(() => {
        const relevantResponses = rsvpResponses.filter((response) => response.weddingSlug === weddingData.wedding.slug);
        const responseByGuestEvent = new Map(relevantResponses.map((response) => [
            `${response.guestId}:${response.eventId}`,
            response,
        ]));
        const eventNameById = new Map(weddingData.events.map((event) => [event.id, event.eventName || 'Event']));
        const getResponse = (guest: WeddingGuest, eventId: string) => responseByGuestEvent.get(`${guest.id}:${eventId}`);
        const createCounts = () => ({
            people: { yes: 0, no: 0, maybe: 0, pending: 0 },
            families: { yes: 0, no: 0, maybe: 0, pending: 0 },
        });
        const addStatus = (counts: ReturnType<typeof createCounts>, guest: WeddingGuest, eventId: string) => {
            const response = getResponse(guest, eventId);
            const status = response?.status || 'pending';
            const normalizedStatus = status === 'yes' || status === 'no' || status === 'maybe' ? status : 'pending';
            const invitedCount = getGuestEventInvitedCount(guest, eventId);
            if (normalizedStatus === 'yes') {
                const attendingCount = getConfirmedRsvpCount(response?.attendingCount, invitedCount);
                counts.people.yes += attendingCount;
                counts.people.no += Math.max(0, invitedCount - attendingCount);
            } else {
                counts.people[normalizedStatus] += invitedCount;
            }
            counts.families[normalizedStatus] += 1;
        };
        const countStatusesForGuests = (guests: WeddingGuest[], selectedEvent?: string) => {
            const counts = createCounts();
            guests.forEach((guest) => {
                guest.invitedEventIds.forEach((eventId) => {
                    if (!selectedEvent || eventId === selectedEvent) addStatus(counts, guest, eventId);
                });
            });
            return counts;
        };
        const eventSummaries = weddingData.events.map((event) => {
            const invitedGuests = weddingData.rsvp.guests.filter((guest) => guest.invitedEventIds.includes(event.id));
            const counts = createCounts();
            invitedGuests.forEach((guest) => addStatus(counts, guest, event.id));
            return {
                event,
                invitedGuests,
                invitedPeople: invitedGuests.reduce((total, guest) => total + getGuestEventInvitedCount(guest, event.id), 0),
                counts,
            };
        });
        const eventMealSummaries = weddingData.events.map((event) => {
            const invitedGuests = weddingData.rsvp.guests.filter((guest) => guest.invitedEventIds.includes(event.id));
            const mealCounts = { veg: 0, nonVeg: 0, jain: 0, other: 0 };
            invitedGuests.forEach((guest) => {
                const response = getResponse(guest, event.id);
                if (response?.status !== 'yes') return;
                const mealPreference = response.mealPreference || guest.mealPreference || '';
                const invitedCount = getGuestEventInvitedCount(guest, event.id);
                const count = getConfirmedRsvpCount(response.attendingCount, invitedCount);
                if (mealPreference === 'veg') mealCounts.veg += count;
                else if (mealPreference === 'nonVeg') mealCounts.nonVeg += count;
                else if (mealPreference === 'jain') mealCounts.jain += count;
                else mealCounts.other += count;
            });
            return {
                event,
                mealCounts,
            };
        });
        const guestSummaries = weddingData.rsvp.guests.map((guest) => {
            const counts = countStatusesForGuests([guest]);
            const guestResponses = guest.invitedEventIds.map((eventId) => getResponse(guest, eventId));
            const mealPreference = guest.mealPreference ?? guestResponses.find((response) => response?.mealPreference)?.mealPreference ?? '';
            const lastUpdated = guestResponses
                .flatMap((response) => response?.updatedAt ? [response.updatedAt] : [])
                .sort()
                .at(-1) ?? '';
            const eventStatuses = guest.invitedEventIds.map((eventId) => {
                const response = getResponse(guest, eventId);
                const status = response?.status || 'pending';
                const label = getGuestRsvpStatusLabel(
                    status,
                    response?.attendingCount,
                    getGuestEventInvitedCount(guest, eventId),
                );
                return {
                    eventId,
                    eventName: eventNameById.get(eventId) ?? 'Event',
                    status,
                    label,
                };
            });
            const statusSummary = eventStatuses.length
                ? eventStatuses.map((item) => `${item.eventName}: ${item.label}`).join(' | ')
                : 'No events selected';
            const compactSummary = `Yes ${counts.families.yes} | No ${counts.families.no} | Maybe ${counts.families.maybe} | Pending ${counts.families.pending}`;
            return { guest, counts, mealPreference, lastUpdated, eventStatuses, statusSummary, compactSummary };
        });
        const replyProgress = { complete: 0, partial: 0, noReply: 0 };
        for (const { eventStatuses } of guestSummaries) {
            if (eventStatuses.length === 0) continue;
            const replyCount = eventStatuses.filter(({ status }) => status !== 'pending').length;
            if (replyCount === eventStatuses.length) replyProgress.complete += 1;
            else if (replyCount > 0) replyProgress.partial += 1;
            else replyProgress.noReply += 1;
        }
        const guestsByCategory = new Map<string, WeddingGuest[]>();
        for (const guest of weddingData.rsvp.guests) {
            if (categoryReportEvent && !guest.invitedEventIds.includes(categoryReportEvent.id)) continue;
            const category = guest.category.trim() || 'Uncategorized';
            const categoryGuests = guestsByCategory.get(category);
            if (categoryGuests) categoryGuests.push(guest);
            else guestsByCategory.set(category, [guest]);
        }
        const categorySummaries = Array.from(guestsByCategory, ([category, guests]) => {
            const counts = countStatusesForGuests(guests, categoryReportEvent?.id);
            const { yes, maybe, no, pending } = counts.people;
            return { category, invitedCount: yes + maybe + no + pending, counts };
        });

        return {
            eventSummaries,
            eventMealSummaries,
            guestSummaries,
            categorySummaries,
            replyProgress,
            responseByGuestEvent,
            guestSummaryById: new Map(guestSummaries.map((summary) => [summary.guest.id, summary])),
        };
    }, [categoryReportEvent, rsvpResponses, weddingData]);
    const guestMessageHistoryByGuestId = useMemo(() => {
        const lookup = new Map<string, GuestMessageHistoryEntry[]>();
        [...guestMessageHistory]
            .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())
            .forEach((entry) => {
                const existing = lookup.get(entry.guestId) ?? [];
                existing.push(entry);
                lookup.set(entry.guestId, existing);
            });
        return lookup;
    }, [guestMessageHistory]);
    const guestCategoryOptions = useMemo(() => (
        Array.from(new Set(
            weddingData.rsvp.guests
                .map((guest) => guest.category.trim())
                .filter(Boolean),
        )).sort((a, b) => a.localeCompare(b))
    ), [weddingData.rsvp.guests]);
    const filteredGuestRows = useMemo(() => {
        const query = guestSearchQuery.trim().toLowerCase();
        const sevenDaysAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);

        return weddingData.rsvp.guests
            .map((guest, guestIndex) => ({ guest, guestIndex }))
            .filter(({ guest }) => {
                const rsvpSummary = rsvpAnalytics.guestSummaryById.get(guest.id);
                const messageHistory = guestMessageHistoryByGuestId.get(guest.id) ?? [];
                const inviteDelivery = dashboardInviteStatuses.get(guest.id)?.state;
                const reminderDelivery = dashboardReminderStatuses.get(guest.id)?.state;
                const hasInvitation = messageHistory.some((entry) => entry.messageType === 'invitation')
                    || isDashboardWhatsAppSent(inviteDelivery);
                const remindersSent = messageHistory.filter((entry) => entry.messageType === 'reminder').length
                    + Number(isDashboardWhatsAppSent(reminderDelivery));
                const statuses = rsvpSummary?.eventStatuses.map((item) => item.status) ?? [];
                const hasResponse = statuses.some((status) => status !== 'pending');
                const hasPendingResponse = statuses.some((status) => status === 'pending');
                const lastUpdatedTime = rsvpSummary?.lastUpdated ? Date.parse(rsvpSummary.lastUpdated) : Number.NaN;
                const hasValidLastUpdated = Number.isFinite(lastUpdatedTime);
                const normalizedCategory = guest.category.trim();
                const readinessChecks = getGuestReadinessChecks(guest);
                const resolvedGuestId = guestAutosaveAliasesRef.current.get(guest.id) ?? guest.id;
                const guestSaveState = guestSaveStateById[guest.id] ?? guestSaveStateById[resolvedGuestId];
                const hasSaveIssue = dirtyGuestIdsRef.current.has(guest.id)
                    || dirtyGuestIdsRef.current.has(resolvedGuestId)
                    || guestSaveState?.phase === 'pending'
                    || guestSaveState?.phase === 'saving'
                    || guestSaveState?.phase === 'error'
                    || Boolean(supabaseWeddingId && !isPersistedGuestMessageId(guest.id));
                const needsAttention = readinessChecks.missingName
                    || readinessChecks.invalidPhone
                    || readinessChecks.noEvents
                    || readinessChecks.invalidInviteeCount
                    || hasSaveIssue;

                const matchesSearch = !query || [
                    guest.guestName,
                    guest.phone,
                    guest.category,
                    rsvpSummary?.statusSummary ?? '',
                    rsvpSummary?.mealPreference ?? '',
                ].some((value) => value.toLowerCase().includes(query));
                const matchesCategory = guestCategoryFilter === 'all'
                    || (guestCategoryFilter === 'uncategorized' ? !normalizedCategory : normalizedCategory === guestCategoryFilter);
                const matchesWhatsApp = guestWhatsAppFilter === 'all'
                    || (guestWhatsAppFilter === 'invite-not-sent' && !hasInvitation)
                    || (guestWhatsAppFilter === 'invite-sent' && hasInvitation)
                    || (guestWhatsAppFilter === 'needs-reminder' && hasInvitation && hasPendingResponse && !isRsvpLoading && !rsvpLoadFailed)
                    || (guestWhatsAppFilter === 'no-reminders' && hasInvitation && remindersSent === 0)
                    || (guestWhatsAppFilter === 'reminders-sent' && remindersSent > 0)
                    || (guestWhatsAppFilter === 'multiple-reminders' && remindersSent > 1)
                    || guestWhatsAppFilter === inviteDelivery
                    || guestWhatsAppFilter === reminderDelivery;
                const matchesRsvp = guestRsvpFilter === 'all'
                    || (guestRsvpFilter === 'no-response' && statuses.length > 0 && !hasResponse)
                    || (guestRsvpFilter === 'pending' && hasPendingResponse)
                    || (guestRsvpFilter === 'complete' && statuses.length > 0 && !hasPendingResponse)
                    || (guestRsvpFilter === 'attending' && statuses.some((status) => status === 'yes'))
                    || (guestRsvpFilter === 'maybe' && statuses.some((status) => status === 'maybe'))
                    || (guestRsvpFilter === 'declined' && statuses.length > 0 && statuses.every((status) => status === 'no'));
                const matchesActivity = guestActivityFilter === 'all'
                    || (guestActivityFilter === 'never' && !hasValidLastUpdated)
                    || (guestActivityFilter === 'last-7-days' && hasValidLastUpdated && lastUpdatedTime >= sevenDaysAgo)
                    || (guestActivityFilter === 'older-than-7-days' && hasValidLastUpdated && lastUpdatedTime < sevenDaysAgo);
                const matchesReadiness = guestReadinessFilter === 'all'
                    || (guestReadinessFilter === 'ready' && !needsAttention)
                    || (guestReadinessFilter === 'needs-attention' && needsAttention)
                    || (guestReadinessFilter === 'save-issue' && hasSaveIssue);

                return matchesSearch
                    && matchesCategory
                    && matchesWhatsApp
                    && matchesRsvp
                    && (!pendingRsvpEventId || rsvpSummary?.eventStatuses.some(({ eventId, status }) => eventId === pendingRsvpEventId && status === 'pending'))
                    && matchesActivity
                    && matchesReadiness;
            });
    }, [
        guestActivityFilter,
        guestCategoryFilter,
        guestMessageHistoryByGuestId,
        dashboardInviteStatuses,
        dashboardReminderStatuses,
        guestReadinessFilter,
        guestRsvpFilter,
        guestSearchQuery,
        guestSaveStateById,
        guestWhatsAppFilter,
        isRsvpLoading,
        pendingRsvpEventId,
        rsvpAnalytics.guestSummaryById,
        rsvpLoadFailed,
        supabaseWeddingId,
        weddingData.rsvp.guests,
    ]);
    const activeGuestFilterCount = [
        Boolean(guestSearchQuery.trim()),
        guestCategoryFilter !== 'all',
        guestWhatsAppFilter !== 'all',
        guestRsvpFilter !== 'all',
        Boolean(pendingRsvpEventId),
        guestActivityFilter !== 'all',
        guestReadinessFilter !== 'all',
    ].filter(Boolean).length;
    const clearGuestFilters = () => {
        setGuestSearchQuery('');
        setGuestCategoryFilter('all');
        setGuestWhatsAppFilter('all');
        setGuestRsvpFilter('all');
        setPendingRsvpEventId('');
        setGuestActivityFilter('all');
        setGuestReadinessFilter('all');
        setGuestPage(1);
    };
    const guestRecordLimit = weddingData.wedding.guestRecordLimit ?? DEFAULT_GUEST_RECORD_LIMIT;

    const inviteeLimit = weddingData.wedding.inviteeLimit ?? DEFAULT_INVITEE_LIMIT;
    const totalGuestPages = Math.max(1, Math.ceil(filteredGuestRows.length / guestPageSize));
    const currentGuestPage = Math.min(guestPage, totalGuestPages);
    const guestPageStartIndex = (currentGuestPage - 1) * guestPageSize;
    const paginatedGuestRows = filteredGuestRows.slice(guestPageStartIndex, guestPageStartIndex + guestPageSize);
    const firstVisibleGuestNumber = filteredGuestRows.length ? guestPageStartIndex + 1 : 0;
    const lastVisibleGuestNumber = Math.min(guestPageStartIndex + guestPageSize, filteredGuestRows.length);
    const hasReachedGuestEntryLimit = weddingData.rsvp.guests.length >= guestRecordLimit;
    const hasReachedInviteeLimit = guestSummary.totalPeople >= inviteeLimit;
    const cannotAddGuest = hasReachedGuestEntryLimit || hasReachedInviteeLimit;
    const areAllVisibleGuestsSelected = paginatedGuestRows.length > 0 && paginatedGuestRows.every(({ guest }) => (
        selectedGuestIds.includes(guest.id)
    ));

    const queueDashboardDraftWrite = () => {
        if (dashboardDraftWriteTimerRef.current !== null) {
            window.clearTimeout(dashboardDraftWriteTimerRef.current);
        }
        dashboardDraftWriteTimerRef.current = window.setTimeout(() => {
            dashboardDraftWriteTimerRef.current = null;
            if (!hasUnsavedChangesRef.current) return;
            const latestWedding = weddingDataRef.current;
            if (supabaseWeddingId) {
                writeDashboardDraft(dashboardDraftStorageKey, latestWedding, savedWeddingContentSignatureRef.current, dirtyGuestIdsRef.current);
            } else {
                window.localStorage.setItem(mockDashboardDraftStorageKey, JSON.stringify(latestWedding));
            }
        }, 600);
    };

    const clearQueuedDashboardDraftWrite = () => {
        if (dashboardDraftWriteTimerRef.current === null) return;
        window.clearTimeout(dashboardDraftWriteTimerRef.current);
        dashboardDraftWriteTimerRef.current = null;
    };

    const syncDashboardDirtyState = () => {
        const hasWebsiteChanges = (
            getWeddingContentDraftSignature(weddingDataRef.current)
            !== savedWeddingContentSignatureRef.current
        );
        const isDirty = hasWebsiteChanges || dirtyGuestIdsRef.current.size > 0;
        hasUnsavedChangesRef.current = isDirty;
        setHasUnsavedChanges(isDirty);
        if (isDirty) {
            queueDashboardDraftWrite();
        } else {
            clearQueuedDashboardDraftWrite();
            if (supabaseWeddingId) clearDashboardDraft(dashboardDraftStorageKey);
            else window.localStorage.setItem(mockDashboardDraftStorageKey, JSON.stringify(weddingDataRef.current));
        }
        return isDirty;
    };

    const updateWeddingData = (updater: (current: SampleWeddingData) => SampleWeddingData, guestId?: string) => {
        if (guestId && pendingGuestDeletionIds.current.has(resolveGuestAutosaveId(guestId))) return;
        const nextWedding = updater(weddingDataRef.current);
        weddingDataRef.current = nextWedding;
        setWeddingData(nextWedding);
        if (guestId) markGuestDirty(guestId);
        syncDashboardDirtyState();
        setSaveStatus('');
        setSaveError('');
        setSaveErrorDetail('');
    };

    const resolveGuestAutosaveId = (guestId: string) => (
        guestAutosaveAliasesRef.current.get(guestId) ?? guestId
    );

    const getGuestInvitationReadiness = (guest: WeddingGuest) => {
        const issues: string[] = [];
        const readinessChecks = getGuestReadinessChecks(guest);
        if (dirtyGuestIdsRef.current.has(resolveGuestAutosaveId(guest.id))) {
            issues.push('Save this guest before sending on WhatsApp.');
        }
        if (supabaseWeddingId && !isPersistedGuestMessageId(guest.id)) issues.push('Wait for this guest to finish saving.');
        if (readinessChecks.missingName) issues.push('Add a guest or family name.');
        if (readinessChecks.invalidPhone) issues.push(readinessChecks.phoneError);
        if (readinessChecks.noEvents) issues.push('Select at least one invited event.');
        if (readinessChecks.invalidInviteeCount) issues.push('Event invitees must be between 1 and Family Size.');
        return { ready: issues.length === 0, issues, message: issues[0] ?? '' };
    };

    const getGuestDraftStatus = (guest: WeddingGuest) => {
        const resolvedGuestId = resolveGuestAutosaveId(guest.id);
        const saveState = guestSaveStateById[resolvedGuestId] ?? guestSaveStateById[guest.id];
        if (saveState?.phase === 'saving') return { label: 'Saving...', tone: 'saving' };
        if (saveState?.phase === 'pending') return { label: 'Unsaved changes', tone: 'pending' };
        if (saveState?.phase === 'error') return { label: 'Save failed', tone: 'error', title: saveState.message };
        const readiness = getGuestInvitationReadiness(guest);
        if (!readiness.ready) return { label: 'Draft saved - needs details', tone: 'attention', title: readiness.message };
        return { label: 'Saved', tone: 'saved' };
    };

    const applySavedGuest = (sourceGuestId: string, savedGuest: WeddingGuest, savedVersion: number) => {
        const resolvedSourceId = resolveGuestAutosaveId(sourceGuestId);
        const currentWedding = weddingDataRef.current;
        const guestIndex = currentWedding.rsvp.guests.findIndex((guest) => (
            guest.id === sourceGuestId || guest.id === resolvedSourceId || guest.id === savedGuest.id
        ));
        if (guestIndex < 0) return;

        const currentGuest = currentWedding.rsvp.guests[guestIndex];
        const currentVersion = Math.max(
            guestAutosaveVersionsRef.current.get(sourceGuestId) ?? savedVersion,
            guestAutosaveVersionsRef.current.get(resolvedSourceId) ?? savedVersion,
            guestAutosaveVersionsRef.current.get(savedGuest.id) ?? savedVersion
        );
        const nextGuest = currentVersion > savedVersion
            ? { ...currentGuest, id: savedGuest.id, updatedAt: savedGuest.updatedAt }
            : savedGuest;
        const hasNewerGuestChanges = currentVersion > savedVersion
            && getGuestDraftSignature(nextGuest) !== getGuestDraftSignature(savedGuest);
        const nextGuests = [...currentWedding.rsvp.guests];
        nextGuests[guestIndex] = nextGuest;
        const nextWedding = {
            ...currentWedding,
            rsvp: { ...currentWedding.rsvp, guests: nextGuests },
        };
        weddingDataRef.current = nextWedding;
        setWeddingData(nextWedding);
        savedGuestSnapshotsRef.current.set(savedGuest.id, cloneGuestDraft(savedGuest));

        if (sourceGuestId !== savedGuest.id) {
            guestAutosaveAliasesRef.current.set(sourceGuestId, savedGuest.id);
            if (resolvedSourceId !== savedGuest.id) guestAutosaveAliasesRef.current.set(resolvedSourceId, savedGuest.id);
            if (pendingGuestDeletionIds.current.has(sourceGuestId)) pendingGuestDeletionIds.current.add(savedGuest.id);
            guestAutosaveVersionsRef.current.set(savedGuest.id, currentVersion);
            dirtyGuestIdsRef.current.delete(sourceGuestId);
            dirtyGuestIdsRef.current.delete(resolvedSourceId);
            setSelectedGuestIds((current) => current.map((id) => id === sourceGuestId ? savedGuest.id : id));
            setExpandedGuestId((current) => current === sourceGuestId ? savedGuest.id : current);
            setEditingGuestField((current) => current?.guestId === sourceGuestId
                ? { ...current, guestId: savedGuest.id }
                : current);
        }
        dirtyGuestIdsRef.current.delete(sourceGuestId);
        dirtyGuestIdsRef.current.delete(resolvedSourceId);
        if (hasNewerGuestChanges) {
            dirtyGuestIdsRef.current.add(savedGuest.id);
        } else {
            dirtyGuestIdsRef.current.delete(savedGuest.id);
        }

        guestAutosaveErrorsRef.current.delete(sourceGuestId);
        guestAutosaveErrorsRef.current.delete(resolvedSourceId);
        guestAutosaveErrorsRef.current.delete(savedGuest.id);
        setGuestSaveStateById((current) => {
            const next = { ...current };
            delete next[sourceGuestId];
            delete next[resolvedSourceId];
            next[savedGuest.id] = { phase: hasNewerGuestChanges ? 'pending' : 'saved' };
            return next;
        });
        syncDashboardDirtyState();
    };

    const persistGuestDraft = async (
        requestedGuestId: string,
        requestedVersion?: number
    ): Promise<boolean> => {
        let guestId = resolveGuestAutosaveId(requestedGuestId);
        if (guestCsvImportInFlightRef.current || pendingGuestDeletionIds.current.has(guestId)) return false;
        const existingSave = guestAutosaveInFlightRef.current.get(guestId);
        if (existingSave) {
            const existingResult = await existingSave;
            guestId = resolveGuestAutosaveId(requestedGuestId);
            if (!existingResult) return false;
            if (!dirtyGuestIdsRef.current.has(guestId)) return existingResult;
            if (guestAutosaveInFlightRef.current.get(guestId) === existingSave) {
                guestAutosaveInFlightRef.current.delete(guestId);
            }
            return persistGuestDraft(guestId);
        }
        guestId = resolveGuestAutosaveId(requestedGuestId);
        if (!dirtyGuestIdsRef.current.has(guestId)) return true;
        const guest = weddingDataRef.current.rsvp.guests.find((item) => item.id === guestId || item.id === requestedGuestId);
        if (!guest) return true;

        const version = requestedVersion
            ?? guestAutosaveVersionsRef.current.get(guest.id)
            ?? guestAutosaveVersionsRef.current.get(requestedGuestId)
            ?? 0;
        setGuestSaveStateById((current) => ({ ...current, [guest.id]: { phase: 'saving' } }));

        if (!supabaseWeddingId) {
            savedGuestSnapshotsRef.current.set(guest.id, cloneGuestDraft(guest));
            dirtyGuestIdsRef.current.delete(guest.id);
            guestAutosaveErrorsRef.current.delete(guest.id);
            setGuestSaveStateById((current) => ({ ...current, [guest.id]: { phase: 'saved' } }));
            syncDashboardDirtyState();
            return true;
        }

        const executeSave = async () => {
            try {
                let result = await saveSupabaseGuestDraft(supabaseWeddingId, guest, {
                    client: authenticatedDataClient ?? undefined,
                });
                if (result.error && isGuestSaveVersionConflict(result.code, result.detail)) {
                    const latest = await loadSupabaseWeddingBundle(supabaseWeddingId, {
                    includeGuests: true,
                    client: authenticatedDataClient ?? undefined,
                });
                    const remoteGuest = latest.wedding?.rsvp.guests.find((item) => item.id === guest.id);
                    if (remoteGuest) {
                        const submittedSignature = getGuestDraftSignature(guest);
                        const remoteSignature = getGuestDraftSignature(remoteGuest);
                        if (remoteSignature === submittedSignature) {
                            applySavedGuest(guest.id, remoteGuest, version);
                            return true;
                        }

                        const baselineGuest = savedGuestSnapshotsRef.current.get(guest.id);
                        if (
                            remoteGuest.updatedAt
                            && baselineGuest
                            && remoteSignature === getGuestDraftSignature(baselineGuest)
                        ) {
                            result = await saveSupabaseGuestDraft(supabaseWeddingId, {
                                ...guest,
                                updatedAt: remoteGuest.updatedAt,
                            }, { client: authenticatedDataClient ?? undefined });
                        }
                    }
                }
                if (result.error || !result.guest) {
                    const message = result.error || 'This guest could not be saved. Please retry.';
                    guestAutosaveErrorsRef.current.set(guest.id, message);
                    setGuestSaveStateById((current) => ({
                        ...current,
                        [guest.id]: { phase: 'error', message },
                    }));
                    setSaveStatus('');
                    setSaveError(message);
                    setSaveErrorDetail(result.detail);
                    return false;
                }
                applySavedGuest(guest.id, result.guest, version);
                return true;
            } catch (error) {
                const detail = error instanceof Error ? error.message : String(error);
                const message = 'This guest could not be saved. Please retry.';
                guestAutosaveErrorsRef.current.set(guest.id, message);
                setGuestSaveStateById((current) => ({
                    ...current,
                    [guest.id]: { phase: 'error', message },
                }));
                setSaveStatus('');
                setSaveError(message);
                setSaveErrorDetail(detail);
                return false;
            }
        };

        const savePromise = guestSaveQueueRef.current
            .catch(() => undefined)
            .then(executeSave);
        guestSaveQueueRef.current = savePromise.then(
            () => undefined,
            () => undefined
        );

        guestAutosaveInFlightRef.current.set(guestId, savePromise);
        try {
            return await savePromise;
        } finally {
            if (guestAutosaveInFlightRef.current.get(guestId) === savePromise) {
                guestAutosaveInFlightRef.current.delete(guestId);
            }
        }
    };

    const markGuestDirty = (guestId: string) => {
        const resolvedId = resolveGuestAutosaveId(guestId);
        const guest = weddingDataRef.current.rsvp.guests.find((item) => item.id === resolvedId);
        const savedGuest = savedGuestSnapshotsRef.current.get(resolvedId);
        const hasSaveInFlight = guestAutosaveInFlightRef.current.has(resolvedId)
            || guestAutosaveInFlightRef.current.has(guestId);
        if (!hasSaveInFlight && guest && savedGuest && getGuestDraftSignature(guest) === getGuestDraftSignature(savedGuest)) {
            dirtyGuestIdsRef.current.delete(resolvedId);
            guestAutosaveErrorsRef.current.delete(resolvedId);
            setGuestSaveStateById((current) => ({ ...current, [resolvedId]: { phase: 'saved' } }));
            return;
        }
        const nextVersion = (guestAutosaveVersionsRef.current.get(resolvedId) ?? 0) + 1;
        guestAutosaveVersionsRef.current.set(resolvedId, nextVersion);
        guestAutosaveErrorsRef.current.delete(resolvedId);
        dirtyGuestIdsRef.current.add(resolvedId);
        setGuestSaveStateById((current) => ({ ...current, [resolvedId]: { phase: 'pending' } }));
    };


    const pruneGuestAutosaveErrors = () => {
        const activeGuestIds = new Set(weddingDataRef.current.rsvp.guests.map((guest) => guest.id));
        guestAutosaveErrorsRef.current.forEach((_message, guestId) => {
            const resolvedId = resolveGuestAutosaveId(guestId);
            if (!activeGuestIds.has(guestId) && !activeGuestIds.has(resolvedId)) {
                guestAutosaveErrorsRef.current.delete(guestId);
                dirtyGuestIdsRef.current.delete(guestId);
                savedGuestSnapshotsRef.current.delete(guestId);
                setGuestSaveStateById((current) => {
                    const next = { ...current };
                    delete next[guestId];
                    return next;
                });
            }
        });
        return Array.from(guestAutosaveErrorsRef.current.keys()).filter((guestId) => {
            const resolvedId = resolveGuestAutosaveId(guestId);
            return activeGuestIds.has(guestId) || activeGuestIds.has(resolvedId);
        });
    };

    const saveDirtyGuests = async () => {
        const dirtyGuestIds = Array.from(dirtyGuestIdsRef.current);
        await Promise.all(dirtyGuestIds.map((guestId) => persistGuestDraft(
            guestId,
            guestAutosaveVersionsRef.current.get(resolveGuestAutosaveId(guestId))
        )));
        await Promise.all(Array.from(guestAutosaveInFlightRef.current.values()));
        return pruneGuestAutosaveErrors();
    };


    const handleSaveGuest = async (guestId: string) => {
        const resolvedId = resolveGuestAutosaveId(guestId);
        setSaveError('');
        setSaveErrorDetail('');
        setSaveStatus('Saving guest...');
        const saved = await persistGuestDraft(
            resolvedId,
            guestAutosaveVersionsRef.current.get(resolvedId)
        );
        setSaveStatus(saved ? 'Guest saved' : '');
        return saved;
    };

    const cancelGuestChanges = (guestId: string) => {
        const resolvedId = resolveGuestAutosaveId(guestId);
        if (guestAutosaveInFlightRef.current.has(resolvedId) || pendingGuestDeletionIds.current.has(resolvedId)) return;
        const snapshot = savedGuestSnapshotsRef.current.get(resolvedId)
            ?? savedGuestSnapshotsRef.current.get(guestId);
        const currentWedding = weddingDataRef.current;
        const nextGuests = snapshot
            ? currentWedding.rsvp.guests.map((guest) => (
                guest.id === guestId || guest.id === resolvedId ? cloneGuestDraft(snapshot) : guest
            ))
            : currentWedding.rsvp.guests.filter((guest) => guest.id !== guestId && guest.id !== resolvedId);
        const nextWedding = {
            ...currentWedding,
            rsvp: { ...currentWedding.rsvp, guests: nextGuests },
        };
        weddingDataRef.current = nextWedding;
        setWeddingData(nextWedding);
        dirtyGuestIdsRef.current.delete(guestId);
        dirtyGuestIdsRef.current.delete(resolvedId);
        guestAutosaveErrorsRef.current.delete(guestId);
        guestAutosaveErrorsRef.current.delete(resolvedId);
        setGuestSaveStateById((current) => {
            const next = { ...current };
            delete next[guestId];
            delete next[resolvedId];
            if (snapshot) next[snapshot.id] = { phase: 'saved' };
            return next;
        });
        setEditingGuestField((current) => current?.guestId === guestId || current?.guestId === resolvedId ? null : current);
        syncDashboardDirtyState();
        setExpandedGuestId((current) => current === guestId || current === resolvedId ? null : current);
        setSaveError('');
        setSaveErrorDetail('');
        setSaveStatus(snapshot ? 'Guest changes discarded' : 'Unsaved guest removed');
    };
    const handleSaveDraft = async () => {
        if (isSaveInFlightRef.current || pendingGuestDeletionIds.current.size || guestCsvImportInFlightRef.current) return false;
        isSaveInFlightRef.current = true;
        setIsSavingDashboard(true);
        setSaveError('');
        setSaveErrorDetail('');
        setSaveStatus('Saving...');

        try {
            if (supabaseWeddingId && hasUnsavedChangesRef.current) {
                // Save the entire draft before making any network requests.
                writeDashboardDraft(dashboardDraftStorageKey, weddingDataRef.current,
                    savedWeddingContentSignatureRef.current, dirtyGuestIdsRef.current);
            }
            let guestSaveFailures = await saveDirtyGuests();
            let recoveredEventCount = 0;
            let dashboardAtSubmission = weddingDataRef.current;
            if (getWeddingContentDraftSignature(dashboardAtSubmission) === savedWeddingContentSignatureRef.current
                && pendingWeddingMediaDeletions.length === 0) {
                const hasRemainingChanges = syncDashboardDirtyState();
                setSaveStatus(hasRemainingChanges ? '' : 'Saved');
                return guestSaveFailures.length === 0 && !hasRemainingChanges;
            }
            let weddingToSave = cloneWedding(dashboardAtSubmission);

            if (supabaseWeddingId) {
                if (validation.slug || validation.brideName || validation.groomName) {
                    setSaveStatus('');
                    setSaveError('Could not save wedding details. Please fix the highlighted wedding fields.');
                    return false;
                }

                const refreshLatestWedding = () => loadSupabaseWeddingBundle(supabaseWeddingId, {
                    includeGuests: true,
                    client: authenticatedDataClient ?? undefined,
                });
                const refreshWeddingForSave = async () => {
                    let refreshed = await refreshLatestWedding();
                    const checkRefresh = () => {
                        if (!refreshed.error && refreshed.wedding) return true;
                        setSaveStatus('');
                        setSaveError('Could not refresh the latest wedding data. Your changes are still on screen; retry.');
                        setSaveErrorDetail(refreshed.error);
                        return false;
                    };
                    if (!checkRefresh() || !refreshed.wedding) return null;
                    const getRebasedWedding = () => rebaseWeddingDraftOnAuthoritativeState(
                        weddingDataRef.current,
                        refreshed.wedding!,
                        savedWeddingContentSignatureRef.current,
                        dirtyGuestIdsRef.current
                    );
                    const rebased = getRebasedWedding();
                    const savedEventIds = new Set(refreshed.wedding.events.map(event => event.id));
                    const missingEvents = rebased.events.filter(event => !savedEventIds.has(event.id));
                    if (missingEvents.length) {
                        const aliases = new Map<string, string>();
                        for (const event of missingEvents) {
                            const recoveryId = await recoveredDashboardEventId(supabaseWeddingId, event.id);
                            const result = savedEventIds.has(recoveryId)
                                ? { error: '', event: refreshed.wedding.events.find(item => item.id === recoveryId) }
                                : await createSupabaseEvent(supabaseWeddingId, event, rebased.events.indexOf(event), {
                                    client: authenticatedDataClient ?? undefined,
                                    recoveryId,
                                });
                            if (result.error || !result.event) {
                                setSaveStatus('');
                                setSaveError('An event could not be recovered. All unsaved edits are still available. Save changes again to retry.');
                                setSaveErrorDetail(result.error);
                                return null;
                            }
                            aliases.set(event.id, result.event.id);
                        }

                        // Update the current draft only after every recovery is confirmed.
                        // Retry IDs are stable, so a partial recovery cannot duplicate events.
                        const current = weddingDataRef.current;
                        const currentGuests = current.rsvp.guests.map(guest =>
                            dirtyGuestIdsRef.current.has(guest.id) ? remapGuestEventIds(guest, aliases) : guest
                        );
                        const remapped = {
                            ...current,
                            events: remapDashboardEventIds(current.events, aliases),
                            rsvp: { ...current.rsvp, guests: currentGuests },
                        };
                        const baseline = JSON.parse(savedWeddingContentSignatureRef.current) as SampleWeddingData;
                        savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature({
                            ...baseline,
                            events: remapDashboardEventIds(baseline.events, aliases),
                        });
                        weddingDataRef.current = remapped;
                        setWeddingData(remapped);
                        currentGuests.forEach((guest, index) => {
                            if (guest !== current.rsvp.guests[index]) markGuestDirty(guest.id);
                        });
                        recoveredEventCount += aliases.size;
                        syncDashboardDirtyState();
                        writeDashboardDraft(dashboardDraftStorageKey, remapped,
                            savedWeddingContentSignatureRef.current, dirtyGuestIdsRef.current);
                        if (dirtyGuestIdsRef.current.size) guestSaveFailures = await saveDirtyGuests();

                        refreshed = await refreshLatestWedding();
                        if (!checkRefresh() || !refreshed.wedding) return null;
                    }
                    return { draft: weddingDataRef.current, wedding: getRebasedWedding() };
                };

                const refreshedWedding = await refreshWeddingForSave();
                if (!refreshedWedding) return false;
                dashboardAtSubmission = refreshedWedding.draft;
                weddingToSave = refreshedWedding.wedding;

                let guestCapacityError = getGuestCapacityError(weddingToSave);
                if (guestCapacityError) {
                    setSaveStatus('');
                    setSaveError(guestCapacityError);
                    return false;
                }

                let result = await saveSupabaseWeddingDashboard(supabaseWeddingId, weddingToSave, {
                    client: authenticatedDataClient ?? undefined,
                });
                if (result.error && (isGuestSaveVersionConflict(undefined, result.detail)
                    || result.detail.toLowerCase().includes('event ids do not belong'))) {
                    const retryWedding = await refreshWeddingForSave();
                    if (!retryWedding) return false;
                    dashboardAtSubmission = retryWedding.draft;
                    weddingToSave = retryWedding.wedding;
                    guestCapacityError = getGuestCapacityError(weddingToSave);
                    if (guestCapacityError) {
                        setSaveStatus('');
                        setSaveError(guestCapacityError);
                        return false;
                    }
                    result = await saveSupabaseWeddingDashboard(supabaseWeddingId, weddingToSave, {
                        client: authenticatedDataClient ?? undefined,
                    });
                }
                if (result.error) {
                    console.error('Could not save dashboard transactionally', {
                        error: result.detail || result.error,
                        weddingId: supabaseWeddingId,
                        mode,
                    });
                    setSaveStatus('');
                    setSaveErrorDetail(result.detail || result.error);
                    setSaveError(result.error + (isAdminMode ? adminRlsHint : ''));
                    return false;
                }

                const submittedEventsById = new Map(weddingToSave.events.map((event) => [event.id, event]));
                weddingToSave.events = result.events.map((savedEvent) => ({
                    ...savedEvent,
                    eventTextPosition: submittedEventsById.get(savedEvent.id)?.eventTextPosition ?? savedEvent.eventTextPosition,
                    eventShowCalendar: submittedEventsById.get(savedEvent.id)?.eventShowCalendar ?? savedEvent.eventShowCalendar,
                }));
                weddingToSave.wedding.updatedAt = result.weddingUpdatedAt || weddingToSave.wedding.updatedAt;
            } else {
                const guestCapacityError = getGuestCapacityError(weddingToSave);
                if (guestCapacityError) {
                    setSaveStatus('');
                    setSaveError(guestCapacityError);
                    return false;
                }
            }

            let mediaCleanupWarning = '';
            if (supabaseWeddingId && pendingWeddingMediaDeletions.length > 0) {
                const deletionResults = await Promise.all(
                    pendingWeddingMediaDeletions.map(async (asset) => ({ asset, result: await deleteWeddingMedia(asset) }))
                );
                const failedDeletions = deletionResults.filter(({ result }) => Boolean(result.error));
                const deletedIds = new Set(
                    deletionResults.filter(({ result }) => !result.error).map(({ asset }) => asset.id)
                );
                setWeddingMedia((current) => current.filter((asset) => !deletedIds.has(asset.id)));
                setPendingWeddingMediaDeletions(failedDeletions.map(({ asset }) => asset));
                if (failedDeletions.length > 0) {
                    mediaCleanupWarning = 'The wedding was saved, but ' + failedDeletions.length + ' image file' + (failedDeletions.length === 1 ? '' : 's') + ' could not be removed. Please try removing ' + (failedDeletions.length === 1 ? 'it' : 'them') + ' again.';
                    setSaveErrorDetail(failedDeletions.map(({ result }) => result.detail || result.error).join(' | '));
                }
            }

            const persistedWedding = cloneWedding(weddingToSave);
            savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(persistedWedding);
            const failedGuestIds = pruneGuestAutosaveErrors();
            if (weddingDataRef.current.rsvp.guests !== dashboardAtSubmission.rsvp.guests) {
                persistedWedding.rsvp.guests = weddingDataRef.current.rsvp.guests;
            } else {
                persistedWedding.rsvp.guests.forEach((guest) => {
                    if (!dirtyGuestIdsRef.current.has(resolveGuestAutosaveId(guest.id))) {
                        savedGuestSnapshotsRef.current.set(guest.id, cloneGuestDraft(guest));
                    }
                });
            }
            const guestSaveWarning = failedGuestIds.length > 0
                ? `${failedGuestIds.length} guest draft${failedGuestIds.length === 1 ? '' : 's'} could not be saved. Website changes were saved; review the guest row${failedGuestIds.length === 1 ? '' : 's'} marked Save failed and retry.`
                : '';
            const submittedContentSignature = getWeddingContentDraftSignature(dashboardAtSubmission);
            const hasNewerWebsiteChanges = getWeddingContentDraftSignature(weddingDataRef.current) !== submittedContentSignature;
            const hasNewerChanges = (
                hasNewerWebsiteChanges
                || dirtyGuestIdsRef.current.size > 0
                || failedGuestIds.length > 0
            );
            if (hasNewerChanges) {
                const currentWedding = rebaseWeddingDraftOnAuthoritativeState(
                    weddingDataRef.current,
                    persistedWedding,
                    submittedContentSignature,
                    dirtyGuestIdsRef.current
                );
                weddingDataRef.current = currentWedding;
                setWeddingData(currentWedding);
                const hasRemainingChanges = syncDashboardDirtyState();
                setSaveStatus(guestSaveWarning
                    ? 'Website changes saved. Guest attention is still needed.'
                    : hasRemainingChanges ? 'Saved earlier changes. Newer changes are still unsaved.' : 'Saved');
            } else {
                setWeddingData(persistedWedding);
                weddingDataRef.current = persistedWedding;
                syncDashboardDirtyState();
                setSaveStatus(mediaCleanupWarning ? 'Saved with image cleanup warning'
                    : recoveredEventCount ? 'Saved. Your event edits were recovered.' : 'Saved');
            }
            const saveWarnings = [guestSaveWarning, mediaCleanupWarning].filter(Boolean);
            if (saveWarnings.length > 0) setSaveError(saveWarnings.join(' '));
            else setSaveError('');
            return true;
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            console.error('Could not save dashboard', {
                error: detail,
                weddingId: supabaseWeddingId,
                mode,
            });
            setSaveStatus('');
            setSaveError('Could not save changes. Your changes are still on screen; retry.');
            setSaveErrorDetail(detail);
            return false;
        } finally {
            isSaveInFlightRef.current = false;
            setIsSavingDashboard(false);
        }
    };

    const handleResetDraft = async () => {
        if (isSaveInFlightRef.current || pendingGuestDeletionIds.current.size || guestAutosaveInFlightRef.current.size) return;
        if (!window.confirm('Discard unsaved changes and reload the last saved version?')) return;
        if (supabaseWeddingId) {
            const refreshed = await loadSupabaseWeddingBundle(supabaseWeddingId, {
                includeGuests: true,
                client: authenticatedDataClient ?? undefined,
            });
            if (!refreshed.wedding || refreshed.error) {
                setSaveError('Could not reload the saved wedding. Your unsaved changes are still available.');
                setSaveErrorDetail(refreshed.error);
                return;
            }
            const nextWedding = normalizeWedding(refreshed.wedding);
            setWeddingData(nextWedding);
            weddingDataRef.current = nextWedding;
            savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(nextWedding);
            resetGuestSaveTracking(nextWedding.rsvp.guests);
        } else {
            const nextWedding = cloneWedding(initialWedding ?? dashboardBaseWedding);
            setWeddingData(nextWedding);
            weddingDataRef.current = nextWedding;
            savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(nextWedding);
            resetGuestSaveTracking(nextWedding.rsvp.guests);
        }
        clearDashboardDraft(dashboardDraftStorageKey);
        if (!supabaseWeddingId) window.localStorage.removeItem(mockDashboardDraftStorageKey);
        setPendingWeddingMediaDeletions([]);
        hasUnsavedChangesRef.current = false;
        setHasUnsavedChanges(false);
        setSaveStatus('');
        setSaveError('');
        setSaveErrorDetail('');
    };

    const refreshPreview = async () => {
        setPreviewError('');
        setIsPreviewRefreshing(true);

        try {
            if (supabaseWeddingId && !hasUnsavedChangesRef.current && !pendingGuestDeletionIds.current.size) {
                const weddingAtRefresh = weddingDataRef.current;
                const refreshed = await loadSupabaseWeddingBundle(supabaseWeddingId, {
                    includeGuests: true,
                    client: authenticatedDataClient ?? undefined,
                });
                if (refreshed.error || !refreshed.wedding) {
                    console.error('Preview load failed:', refreshed.error);
                    setPreviewError('Could not load preview. Please refresh or try again.');
                    setIsPreviewRefreshing(false);
                    return;
                }

                if (weddingDataRef.current === weddingAtRefresh && !pendingGuestDeletionIds.current.size) {
                    const nextWedding = normalizeWedding(refreshed.wedding);
                    setWeddingData(nextWedding);
                    weddingDataRef.current = nextWedding;
                    savedWeddingContentSignatureRef.current = getWeddingContentDraftSignature(nextWedding);
                    resetGuestSaveTracking(nextWedding.rsvp.guests);
                }
            }

            setPreviewRefreshNonce((current) => current + 1);
        } catch (error) {
            console.error('Preview load failed:', error);
            setPreviewError('Could not load preview. Please refresh or try again.');
        } finally {
            setIsPreviewRefreshing(false);
        }
    };

    const clearMockRsvpResponses = () => {
        window.localStorage.removeItem(mockRsvpResponsesStorageKey);
        setRsvpResponses([]);
    };

    const updateCouple = <Key extends keyof SampleWeddingData['couple']>(
        key: Key,
        value: SampleWeddingData['couple'][Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            couple: {
                ...current.couple,
                [key]: value,
            },
            closing: key === 'displayName'
                ? { ...current.closing, coupleDisplayName: String(value) }
                : current.closing,
            wedding: key === 'displayName'
                ? { ...current.wedding, pageTitle: `${String(value)} | Shaadi Nyota` }
                : current.wedding,
        }));
    };

    const updateClosing = <Key extends keyof SampleWeddingData['closing']>(
        key: Key,
        value: SampleWeddingData['closing'][Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            closing: {
                ...current.closing,
                [key]: value,
            },
        }));
    };

    const updateRsvp = <Key extends keyof SampleWeddingData['rsvp']>(
        key: Key,
        value: SampleWeddingData['rsvp'][Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                [key]: value,
            },
        }));
    };
    const setClosingGalleryImage = (target: number | 'add', imageSrc: string) => {
        updateWeddingData((current) => {
            const images = current.closing.carouselImages.filter(Boolean);
            if (target === 'add') {
                if (!images.includes(imageSrc)) {
                    images.push(imageSrc);
                }
            } else {
                images[target] = imageSrc;
            }
            return {
                ...current,
                closing: {
                    ...current.closing,
                    includePhotos: true,
                    carouselImages: images.slice(0, closingGalleryMaxImages),
                },
            };
        });
        setClosingImagePickerTarget(null);
    };

    const removeClosingGalleryImage = (index: number) => {
        updateWeddingData((current) => ({
            ...current,
            closing: {
                ...current.closing,
                carouselImages: current.closing.carouselImages.filter((_, imageIndex) => imageIndex !== index),
            },
        }));
    };

    const uploadWeddingImage = async (
        file: File,
        section: WeddingMediaSection,
        onUploaded: (imageSrc: string) => void
    ) => {
        if (!supabaseWeddingId) {
            setSaveError('Custom uploads are available after the wedding has been saved to Supabase.');
            return;
        }

        setSaveError('');
        setSaveErrorDetail('');
        setMediaUploadingSection(section);
        if (section === 'closing-gallery') setIsClosingImageUploading(true);
        const result = await uploadWeddingMedia({ weddingId: supabaseWeddingId, file, section });
        setMediaUploadingSection('');
        if (section === 'closing-gallery') setIsClosingImageUploading(false);

        if (result.error || !result.asset) {
            setSaveError(result.error || 'Could not upload this image.');
            setSaveErrorDetail(result.detail);
            if (result.error.includes('migration')) setWeddingMediaSetupRequired(true);
            return;
        }

        setWeddingMedia((current) => [result.asset!, ...current]);
        onUploaded(result.asset.publicUrl);
    };

    const removeWeddingMediaAsset = async (asset: WeddingMediaAsset) => {
        const usageLabels = getWeddingMediaUsageLabels(weddingDataRef.current, asset.publicUrl);
        if (usageLabels.length > 0) {
            const confirmed = window.confirm(
                `This image is used in ${usageLabels.join(', ')}. Removing it will clear the image from every listed section when you save. Continue?`
            );
            if (!confirmed) return;

            updateWeddingData((current) => removeWeddingMediaReferences(current, asset.publicUrl));
            setPendingWeddingMediaDeletions((current) => (
                current.some((item) => item.id === asset.id) ? current : [...current, asset]
            ));
            setSaveStatus('Image removal is ready. Save changes to update the live invitation.');
            return;
        }

        if (!window.confirm('Remove this image from your wedding media library?')) return;
        const result = await deleteWeddingMedia(asset);
        if (result.error) {
            setSaveError(result.error);
            setSaveErrorDetail(result.detail);
            return;
        }
        setWeddingMedia((current) => current.filter((item) => item.id !== asset.id));
    };

    const uploadClosingGalleryImage = async (file: File) => {
        if (closingImagePickerTarget === null) return;
        await uploadWeddingImage(file, 'closing-gallery', (imageSrc) => {
            setClosingGalleryImage(closingImagePickerTarget, imageSrc);
        });
    };

    const updateWeddingShellField = <Key extends keyof SampleWeddingData['wedding']>(
        key: Key,
        value: SampleWeddingData['wedding'][Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            wedding: {
                ...current.wedding,
                [key]: value,
            },
        }));
    };

    const updateEvent = <Key extends keyof WeddingEvent>(
        index: number,
        key: Key,
        value: WeddingEvent[Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            events: current.events.map((event, eventIndex) => (
                eventIndex === index ? { ...event, [key]: value } : event
            )),
        }));
    };

    const moveEvent = (index: number, direction: -1 | 1) => {
        updateWeddingData((current) => {
            const targetIndex = index + direction;
            if (targetIndex < 0 || targetIndex >= current.events.length) return current;
            const nextEvents = [...current.events];
            [nextEvents[index], nextEvents[targetIndex]] = [nextEvents[targetIndex], nextEvents[index]];
            return {
                ...current,
                events: nextEvents,
            };
        });
    };

    const addEvent = async () => {
        const mediaSource = weddingData.events[0];
        const newEvent: WeddingEvent = {
            id: `event-${Date.now()}`,
            eventKey: '',
            eventVisualKey: '',
            eventTextStyle: 'auto',
            eventTextPosition: 'top',
            eventAnimationKey: 'none',
            eventShowCalendar: true,
            eventName: 'New Event',
            date: '1st January 2027',
            startTime: '7:00 PM',
            venueName: '',
            city: '',
            mapsUrl: '',
            dressCode: '',
            foregroundImageSrc: mediaSource?.foregroundImageSrc ?? '/assets/reception.png',
            backgroundImageSrc: mediaSource?.backgroundImageSrc ?? '/assets/reception-bg.png',
            calendarTitle: `${weddingData.couple.displayName} New Event`,
            calendarDescription: `New event for ${weddingData.couple.displayName}.`,
        };

        if (supabaseWeddingId) {
            setSaveError('');
            const result = await createSupabaseEvent(supabaseWeddingId, newEvent, weddingData.events.length, {
                client: authenticatedDataClient ?? undefined,
            });
            if (result.error || !result.event) {
                console.warn('Could not add event', result.error);
                setSaveErrorDetail(result.error ?? '');
                setSaveError(`Could not add event.${isAdminMode ? adminRlsHint : ''}`);
                return;
            }
            updateWeddingData((current) => ({
                ...current,
                events: [...current.events, result.event],
            }));
            return;
        }

        updateWeddingData((current) => ({
            ...current,
            events: [...current.events, newEvent],
        }));
    };

    const deleteEvent = async (index: number) => {
        const eventToDelete = weddingData.events[index];
        const assignedGuests = weddingData.rsvp.guests.filter((guest) => guest.invitedEventIds.includes(eventToDelete?.id ?? '')).length;
        const responseCount = rsvpResponses.filter((response) => response.eventId === eventToDelete?.id).length;
        const impact = assignedGuests || responseCount
            ? ` This will also permanently remove ${assignedGuests} guest assignment${assignedGuests === 1 ? '' : 's'} and ${responseCount} RSVP response${responseCount === 1 ? '' : 's'}.`
            : '';
        if (!eventToDelete || !window.confirm(`Delete ${eventToDelete.eventName || 'this event'}?${impact}`)) return;
        if (supabaseWeddingId && eventToDelete) {
            const result = await deleteSupabaseEvent(supabaseWeddingId, eventToDelete.id);
            if (result.error) {
                console.warn('Could not delete event', result.error);
                setSaveErrorDetail(result.detail || result.error);
                setSaveError(`${result.error}${isAdminMode ? adminRlsHint : ''}`);
                return;
            }
        }
        updateWeddingData((current) => ({
            ...current,
            events: current.events.filter(event => event.id !== eventToDelete.id),
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest) => ({
                    ...guest,
                    invitedEventIds: guest.invitedEventIds.filter((eventId) => eventId !== eventToDelete?.id),
                    invitedEventCounts: Object.fromEntries(Object.entries(guest.invitedEventCounts ?? {}).filter(([eventId]) => eventId !== eventToDelete?.id)),
                    invitedEventDisplayModes: Object.fromEntries(Object.entries(guest.invitedEventDisplayModes ?? {}).filter(([eventId]) => eventId !== eventToDelete?.id)),
                })),
            },
        }));
    };

    const updateGuest = <Key extends keyof WeddingGuest>(
        index: number,
        key: Key,
        value: WeddingGuest[Key]
    ) => {
        const guestId = weddingDataRef.current.rsvp.guests[index]?.id;
        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest, guestIndex) => (
                    guestIndex === index ? { ...guest, [key]: value } : guest
                )),
            },
        }), guestId);
    };

    const updateGuestFamilySize = (index: number, value: number) => {
        const familySize = normalizeInvitedCount(value);
        const currentGuest = weddingDataRef.current.rsvp.guests[index];
        if (currentGuest && normalizeInvitedCount(currentGuest.invitedCount) === familySize) return true;
        const nextPeopleTotal = guestSummary.totalPeople - normalizeInvitedCount(currentGuest?.invitedCount) + familySize;
        if (familySize > MAX_GUEST_FAMILY_SIZE) {
            setSaveError(`Family Size cannot be more than ${MAX_GUEST_FAMILY_SIZE}. Split larger groups into separate guest entries.`);
            return false;
        }
        if (nextPeopleTotal > inviteeLimit) {
            setSaveError(`This wedding supports up to ${inviteeLimit.toLocaleString()} people. Reduce another Family Size before increasing this one.`);
            return false;
        }
        const guestId = weddingDataRef.current.rsvp.guests[index]?.id;
        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest, guestIndex) => {
                    if (guestIndex !== index) return guest;
                    const previousFamilySize = normalizeInvitedCount(guest.invitedCount);
                    const invitedEventCounts = Object.fromEntries(
                        Object.entries(guest.invitedEventCounts ?? {}).map(([eventId, count]) => [
                            eventId,
                            guest.invitedEventDisplayModes?.[eventId] === 'all'
                                || (!guest.invitedEventDisplayModes?.[eventId] && normalizeInvitedCount(count) >= previousFamilySize)
                                ? familySize
                                : Math.min(normalizeInvitedCount(count), familySize),
                        ])
                    );
                    return { ...guest, invitedCount: familySize, invitedEventCounts };
                }),
            },
        }), guestId);
        return true;
    };
    const saveGuestDetails = async (guestId: string, fields: { guestName: string; phone: string; category: string; familySize: number }) => {
        const resolvedId = resolveGuestAutosaveId(guestId);
        const guestIndex = weddingDataRef.current.rsvp.guests.findIndex((guest) => guest.id === resolvedId);
        if (guestIndex < 0) return false;
        const currentGuest = weddingDataRef.current.rsvp.guests[guestIndex];
        const phoneChanged = fields.phone !== currentGuest.phone;
        const validatedPhone = phoneChanged ? validateGuestPhone(fields.phone) : null;
        if (validatedPhone?.error) return false;
        if (!updateGuestFamilySize(guestIndex, fields.familySize)) return false;
        for (const key of ["guestName", "category"] as const) {
            const value = fields[key].trim();
            if (currentGuest[key] !== value) updateGuest(guestIndex, key, value);
        }
        if (validatedPhone && currentGuest.phone !== validatedPhone.canonicalPhone) {
            updateGuest(guestIndex, 'phone', validatedPhone.canonicalPhone);
        }
        if (!dirtyGuestIdsRef.current.has(resolvedId)) {
            setEditingGuestField(null);
            return true;
        }
        return handleSaveGuest(resolvedId);
    };
    const toggleGuestEvent = (guestIndex: number, eventId: string) => {
        const currentGuest = weddingDataRef.current.rsvp.guests[guestIndex];
        const isSelected = currentGuest.invitedEventIds.includes(eventId);
        const nextEventIds = isSelected
            ? currentGuest.invitedEventIds.filter((id) => id !== eventId)
            : [...currentGuest.invitedEventIds, eventId];
        const nextEventCounts = { ...(currentGuest.invitedEventCounts ?? {}) };
        const nextEventDisplayModes = { ...(currentGuest.invitedEventDisplayModes ?? {}) };
        if (isSelected) {
            delete nextEventCounts[eventId];
            delete nextEventDisplayModes[eventId];
        } else {
            nextEventCounts[eventId] = normalizeInvitedCount(currentGuest.invitedCount);
        }

        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest, index) => {
                    if (index !== guestIndex) return guest;
                    return {
                        ...guest,
                        invitedEventIds: nextEventIds,
                        invitedEventCounts: nextEventCounts,
                        invitedEventDisplayModes: nextEventDisplayModes,
                    };
                }),
            },
        }), currentGuest.id);
        void persistGuestDraft(currentGuest.id);
    };

    const updateGuestEventInvitedCount = (guestIndex: number, eventId: string, value: number) => {
        const guestId = weddingDataRef.current.rsvp.guests[guestIndex]?.id;
        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest, index) => {
                    if (index !== guestIndex) return guest;
                    return {
                        ...guest,
                        invitedEventCounts: {
                            ...(guest.invitedEventCounts ?? {}),
                            [eventId]: normalizeInvitedCount(value),
                        },
                        invitedEventDisplayModes: {
                            ...(guest.invitedEventDisplayModes ?? {}),
                            [eventId]: 'number',
                        },
                    };
                }),
            },
        }), guestId);
        if (guestId) void persistGuestDraft(guestId);
    };

    const updateGuestEventInviteScope = (guestIndex: number, eventId: string, scope: InviteeCountDisplayMode) => {
        const guestId = weddingDataRef.current.rsvp.guests[guestIndex]?.id;
        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: current.rsvp.guests.map((guest, index) => {
                    if (index !== guestIndex) return guest;
                    const familySize = normalizeInvitedCount(guest.invitedCount);
                    const currentCount = getGuestEventInvitedCount(guest, eventId);
                    const nextCount = scope === 'all'
                        ? familySize
                        : Math.max(1, Math.min(currentCount, familySize));
                    return {
                        ...guest,
                        invitedEventCounts: {
                            ...(guest.invitedEventCounts ?? {}),
                            [eventId]: nextCount,
                        },
                        invitedEventDisplayModes: {
                            ...(guest.invitedEventDisplayModes ?? {}),
                            [eventId]: scope,
                        },
                    };
                }),
            },
        }), guestId);
        if (guestId) void persistGuestDraft(guestId);
    };
    const addGuest = () => {
        if (cannotAddGuest) {
            setSaveError(hasReachedGuestEntryLimit
                ? `This wedding already has the maximum ${guestRecordLimit.toLocaleString()} guest entries.`
                : `This wedding already has the maximum ${inviteeLimit.toLocaleString()} people.`);
            return;
        }
        const newGuest: WeddingGuest = {
            id: `guest-${Date.now()}`,
            guestName: '',
            phone: '',
            invitedCount: 1,
            category: '',
            inviteCode: Math.random().toString(36).slice(2, 8),
            invitedEventIds: [],
            invitedEventCounts: {},
            invitedEventDisplayModes: {},
        };

        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: [newGuest, ...current.rsvp.guests],
            },
        }), newGuest.id);
        clearGuestFilters();
        setExpandedGuestId(newGuest.id);
        setSaveError('');
        setSaveErrorDetail('');
        setSaveStatus('New guest draft created. Use the edit icons to complete text details; Family Size and invited-event changes save automatically.');
        void persistGuestDraft(newGuest.id);
    };

    const getGuestInviteLink = (guest: WeddingGuest) => {
        return `/${weddingData.wedding.slug}/invite/${guest.inviteCode}`;
    };

    const getGuestInviteUrl = (guest: WeddingGuest) => `${window.location.origin}${getGuestInviteLink(guest)}`;

    const getManualWhatsAppMessage = (guest: WeddingGuest, kind: GuestMessageType) => {
        const inviteLink = getGuestInviteUrl(guest);
        const template = kind === 'reminder' ? weddingData.whatsapp.reminderMessage : weddingData.whatsapp.inviteMessage;
        return formatWhatsAppSharingMessage(template, kind, {
            guestName: guest.guestName.trim(),
            coupleName: weddingData.couple.displayName,
            brideName: weddingData.couple.brideName,
            groomName: weddingData.couple.groomName,
            inviteLink,
        });
    };

    const getManualWhatsAppUrl = (digits: string, message: string) => {
        // Use the web composer on desktop to preserve emoji in prefilled messages.
        const isMobile = /Android|iPhone|iPad|iPod/i.test(window.navigator.userAgent);
        const url = new URL(isMobile ? `https://wa.me/${digits}` : 'https://web.whatsapp.com/send');
        if (!isMobile) url.searchParams.set('phone', digits);
        url.searchParams.set('text', message);
        return url.href;
    };

    const applyGuestHistoryChange = (update: (entries: GuestMessageHistoryEntry[]) => GuestMessageHistoryEntry[]) => {
        try {
            const cachedHistory = loadStoredGuestMessageHistory(guestMessageHistoryStorageScope);
            persistStoredGuestMessageHistory(guestMessageHistoryStorageScope, update(cachedHistory));
        } catch {
            // A wedding backed by Supabase can recover its history from the server.
            if (!supabaseWeddingId) return false;
        }
        setGuestMessageHistory(update);
        if (supabaseWeddingId) setGuestMessageHistoryVersion((version) => version + 1);
        return true;
    };

    const recordManualWhatsAppSend = async (guest: WeddingGuest, kind: GuestMessageType, message: string) => {
        const key = `${guest.id}:${kind}`;
        if (recordingGuestMessages.current.has(key)) return false;
        recordingGuestMessages.current.add(key);
        try {
            let entry: GuestMessageHistoryEntry;
            if (supabaseWeddingId) {
                const result = await recordGuestMessageSent({
                    weddingId: supabaseWeddingId,
                    guestId: guest.id,
                    messageType: kind,
                    messageSnapshot: message,
                });
                if (!result.entry) return false;
                entry = result.entry;
            } else {
                const sentAt = new Date().toISOString();
                entry = {
                    id: window.crypto.randomUUID(),
                    weddingId: `mock:${weddingData.wedding.slug}`,
                    guestId: guest.id,
                    messageType: kind,
                    messageSnapshot: message,
                    sentAt,
                    recordedBy: user?.id,
                    createdAt: sentAt,
                };
            }
            return applyGuestHistoryChange((current) => [entry, ...current.filter((item) => item.id !== entry.id)]);
        } catch {
            return false;
        } finally {
            recordingGuestMessages.current.delete(key);
        }
    };

    const removeManualWhatsAppSend = async (entryId: string) => {
        try {
            if (supabaseWeddingId) {
                const result = await removeGuestMessageHistoryEntry(supabaseWeddingId, entryId);
                if (result.error) return false;
            }

            return applyGuestHistoryChange((current) => current.filter((entry) => entry.id !== entryId));
        } catch {
            return false;
        }
    };

    const copyGuestInviteLink = async (guest: WeddingGuest) => {
        if (!isWeddingWebsiteLive || !guest.inviteCode) return false;
        try {
            await window.navigator.clipboard.writeText(getGuestInviteUrl(guest));
            return true;
        } catch {
            return false;
        }
    };

    const guestEventCountLabel = (guest: WeddingGuest, eventId: string) => {
        const count = getGuestEventInvitedCount(guest, eventId);
        return getGuestEventInviteScope(guest, eventId) === "all" ? "All (" + count + ")" : count;
    };

    const renderGuestRsvpActivity = (guestId: string) => {
        const response = rsvpAnalytics.guestSummaryById.get(guestId);
        if (isRsvpLoading) return <p className="guest-rsvp-progress">Loading RSVP…</p>;
        if (rsvpLoadFailed) return <p className="guest-rsvp-progress">RSVP unavailable</p>;
        const statuses = response?.eventStatuses ?? [];
        const lastReply = response?.lastUpdated ? new Date(response.lastUpdated) : null;
        return (
            <div className="guest-rsvp-detail">
                <strong className="guest-rsvp-progress">{getGuestRsvpProgress(statuses.map(({ status }) => status))}</strong>
                {statuses.length > 0 && (
                    <dl className="guest-rsvp-status-list">
                        {statuses.map(({ eventId, eventName, status, label }) => (
                            <div key={eventId}><dt>{eventName}</dt><dd data-status={status}>{status === 'pending' ? 'Awaiting reply' : label}</dd></div>
                        ))}
                    </dl>
                )}
                {lastReply && Number.isFinite(lastReply.getTime()) && (
                    <small className="guest-rsvp-date">Last reply <time dateTime={response?.lastUpdated} title={lastReply.toLocaleString()}>
                        {lastReply.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </time></small>
                )}
            </div>
        );
    };

    const renderGuestInvitationActions = (guest: WeddingGuest, renderLayout?: (sharing: ReactNode, activity: ReactNode) => ReactNode) => {
        const history = guestMessageHistoryByGuestId.get(guest.id) ?? [];
        const invite = dashboardInviteStatuses.get(guest.id);
        const invitationRecorded = history.some((entry) => entry.messageType === 'invitation');
        const wasInvited = invitationRecorded || isDashboardWhatsAppSent(invite?.state);
        const awaitingRsvp = rsvpAnalytics.guestSummaryById.get(guest.id)?.eventStatuses.some(({ status }) => status === 'pending');
        const digits = validateGuestPhone(guest.phone).whatsappDigits;
        const isSaved = !dirtyGuestIdsRef.current.has(resolveGuestAutosaveId(guest.id))
            && (!supabaseWeddingId || isPersistedGuestMessageId(guest.id));
        const recordIssue = isSaved ? '' : 'Save this guest before recording a send.';
        const inviteIssue = sharingIssue || getGuestInvitationReadiness(guest).message
            || (!digits ? 'Add a valid phone number.' : '')
            || (!guest.inviteCode ? 'Save this guest to create their invitation link.' : '');
        const reminderIssue = inviteIssue
            || (isGuestMessageHistoryLoading || isRsvpLoading ? 'Guest activity is still loading.' : '')
            || (rsvpLoadFailed ? 'Refresh the page to check this guest’s RSVP before sending a reminder.' : '')
            || (!wasInvited ? 'Send or record the invitation first.' : '')
            || (!awaitingRsvp ? 'This guest has answered all invited events.' : '');
        const inviteMessage = inviteIssue ? '' : getManualWhatsAppMessage(guest, 'invitation');
        const reminderMessage = reminderIssue ? '' : getManualWhatsAppMessage(guest, 'reminder');
        return (
            <DashboardGuestInvitationActions
                invite={invite}
                reminder={dashboardReminderStatuses.get(guest.id)}
                history={history}
                recordIssue={recordIssue}
                checkingDelivery={dashboardWhatsApp.loading || isGuestMessageHistoryLoading}
                historyError={Boolean(guestMessageHistoryError)}
                copyIssue={sharingIssue || (!isSaved || !guest.inviteCode ? 'Save this guest before sharing their invitation.' : '')}
                inviteIssue={inviteIssue}
                reminderIssue={reminderIssue}
                inviteUrl={digits && inviteMessage ? getManualWhatsAppUrl(digits, inviteMessage) : ''}
                reminderUrl={digits && reminderMessage ? getManualWhatsAppUrl(digits, reminderMessage) : ''}
                onCopy={() => copyGuestInviteLink(guest)}
                onRecord={(kind) => recordManualWhatsAppSend(guest, kind, guest.inviteCode ? getManualWhatsAppMessage(guest, kind) : '')}
                onRemove={removeManualWhatsAppSend}
                renderLayout={renderLayout}
            />
        );
    };

    const copyWeddingWebsiteUrl = async () => {
        await window.navigator.clipboard?.writeText(weddingWebsiteUrl);
        setSaveStatus('Copied website URL');
    };
    const navigateToDashboardTab = (tab: DashboardTab) => {
        const nextTab = tab === 'open-invitations' ? 'guests' : tab;
        if (tab === 'open-invitations') {
            writeDashboardInvitationView(dashboardInvitationViewStorageKey, 'open');
            setInvitationManagementView('open');
        }
        writeDashboardActiveTab(dashboardActiveTabStorageKey, nextTab);
        setActiveTab(nextTab);
    };
    const selectInvitationManagementView = (view: InvitationManagementView) => {
        writeDashboardInvitationView(dashboardInvitationViewStorageKey, view);
        setInvitationManagementView(view);
    };
    const showGuestsByRsvp = (filter: GuestRsvpFilter, eventId = '') => {
        clearGuestFilters();
        setGuestRsvpFilter(filter);
        setPendingRsvpEventId(eventId);
        setSelectedGuestIds([]);
        selectInvitationManagementView('individual');
        navigateToDashboardTab('guests');
    };
    const activeDashboardGroup = dashboardTabGroups.find((group) => group.tabs.some((tab) => tab.id === activeTab));
    const isWebsiteEditor = activeDashboardGroup?.label === 'Website' || activeTab === 'rsvp-settings';
    const returnFromPreview = useRef<DashboardTab>('opening-reveal');
    const guestBeingEdited = editingGuestField && weddingData.rsvp.guests.find((guest) => guest.id === editingGuestField.guestId);
    const openDashboardPreview = () => {
        if (activeTab !== 'preview') returnFromPreview.current = activeTab;
        navigateToDashboardTab('preview');
    };
    const openWorkspaceBilling = () => {
        navigateToDashboardTab("overview");
        window.requestAnimationFrame(() => {
            const billing = document.getElementById("workspace-billing");
            if (billing instanceof HTMLDetailsElement) {
                billing.open = true;
                billing.scrollIntoView({ block: "nearest" });
            }
        });
    };
    const updateLinkPreview = (field: 'previewTitle' | 'previewDescription' | 'previewImageSrc', value: string) => {
        updateWeddingData((current) => ({ ...current, whatsapp: { ...current.whatsapp, [field]: value } }));
    };

    const getGuestCsvEventHeaders = () => weddingData.events.map((event) => event.eventName);

    const getGuestCsvEventValue = (guest: WeddingGuest, event: WeddingEvent) => {
        const isInvited = guest.invitedEventIds.includes(event.id);
        if (!isInvited) return 0;
        const eventInvitees = getGuestEventInvitedCount(guest, event.id);
        return getGuestEventInviteScope(guest, event.id) === 'all' ? 'All' : eventInvitees;
    };

    const downloadGuestCsvTemplate = () => {
        downloadCsv(`${weddingData.wedding.slug}-guest-template.csv`, [
            [...guestCsvBaseHeaders, ...getGuestCsvEventHeaders()],
        ]);
    };

    const exportGuestsCsv = () => {
        const rows: Array<Array<string | number>> = [[
            ...guestCsvBaseHeaders,
            'inviteCode',
            'inviteLink',
            ...getGuestCsvEventHeaders(),
        ]];

        weddingData.rsvp.guests.forEach((guest) => {
            rows.push([
                guest.guestName,
                guest.phone,
                guest.invitedCount,
                guest.category,
                guest.inviteCode,
                isWeddingWebsiteLive && guest.inviteCode ? getGuestInviteUrl(guest) : '',
                ...weddingData.events.map((event) => getGuestCsvEventValue(guest, event)),
            ]);
        });

        downloadCsv(`${weddingData.wedding.slug}-guests.csv`, rows);
    };

    const buildGuestCsvAnalysis = async (file: File, mode: CsvImportMode): Promise<GuestCsvAnalysis> => {
        const issues: GuestCsvIssue[] = [];
        const addIssue = (
            level: GuestCsvIssueLevel,
            message: string,
            row?: number,
            column?: string,
            value?: string
        ) => issues.push({ level, message, row, column, value });
        const emptyAnalysis = (): GuestCsvAnalysis => ({
            fileName: file.name,
            guests: [],
            issues,
            totalRows: 0,
            validRows: 0,
            resultingGuestEntries: weddingData.rsvp.guests.length,
            resultingPeople: guestSummary.totalPeople,
            preservedGuests: 0,
            phoneNormalizations: [],
        });

        if (!file.name.toLowerCase().endsWith('.csv')) {
            addIssue('error', 'Choose a file with a .csv extension.');
            return emptyAnalysis();
        }
        if (file.size === 0) {
            addIssue('error', 'The selected CSV file is empty.');
            return emptyAnalysis();
        }
        if (file.size > MAX_GUEST_CSV_BYTES) {
            addIssue('error', `CSV files must be 5 MB or smaller. This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB.`);
            return emptyAnalysis();
        }

        const parsedCsv = parseCsv(await file.text());
        if (parsedCsv.error) {
            addIssue('error', parsedCsv.error);
            return emptyAnalysis();
        }
        if (parsedCsv.rows.length < 2) {
            addIssue('error', 'CSV must include a header row and at least one guest row.');
            return emptyAnalysis();
        }

        const [headers, ...dataRows] = parsedCsv.rows;
        const normalizedHeaders = headers.map(normalizeCsvHeader);
        const duplicateHeaders = Array.from(new Set(normalizedHeaders.filter((header, index) => (
            header && normalizedHeaders.indexOf(header) !== index
        ))));
        duplicateHeaders.forEach((header) => addIssue('error', `The column "${header}" appears more than once.`));

        const headerIndex = (name: string) => normalizedHeaders.indexOf(normalizeCsvHeader(name));
        guestCsvRequiredHeaders.forEach((header) => {
            if (headerIndex(header) < 0) addIssue('error', `Required column "${header}" is missing.`, 1, header);
        });
        const familySizeIndex = headerIndex('familySize') >= 0 ? headerIndex('familySize') : headerIndex('invitedCount');
        if (familySizeIndex < 0) addIssue('error', 'Required column "familySize" is missing.', 1, 'familySize');

        const normalizedEventNames = weddingData.events.map((event) => normalizeCsvHeader(event.eventName));
        const duplicateEventNames = Array.from(new Set(normalizedEventNames.filter((name, index) => (
            name && normalizedEventNames.indexOf(name) !== index
        ))));
        duplicateEventNames.forEach((name) => addIssue(
            'error',
            `Two current events normalize to "${name}". Rename one event before importing so assignments are unambiguous.`
        ));

        if (issues.some((issue) => issue.level === 'error')) return {
            ...emptyAnalysis(),
            totalRows: dataRows.length,
        };

        const ignoredHeaderKeys = new Set([...guestCsvBaseHeaders, ...guestCsvMetadataHeaders, ...guestCsvLegacyHeaders].map(normalizeCsvHeader));
        const usedEventColumnIndexes = new Set<number>();
        const findHeaderIndex = (candidates: string[]) => normalizedHeaders.findIndex((header) => (
            candidates.some((candidate) => normalizeCsvHeader(candidate) === header)
        ));
        const eventColumns = weddingData.events
            .map((event) => {
                const statusIndex = findHeaderIndex([event.eventName, event.id]);
                const inviteeIndex = findHeaderIndex([
                    inviteeCountHeader(event.eventName),
                    `${event.eventName} Count`,
                    `${event.eventName} Invited Count`,
                    inviteeCountHeader(event.id),
                ]);
                if (statusIndex >= 0) usedEventColumnIndexes.add(statusIndex);
                if (inviteeIndex >= 0) usedEventColumnIndexes.add(inviteeIndex);
                if (statusIndex < 0 && inviteeIndex < 0) return null;
                return { statusIndex, inviteeIndex, eventId: event.id, eventName: event.eventName };
            })
            .filter((column): column is { statusIndex: number; inviteeIndex: number; eventId: string; eventName: string } => Boolean(column));

        if (!eventColumns.length) {
            addIssue('error', 'No CSV column matches a current wedding event. Download a fresh template and try again.');
        }
        headers.forEach((header, index) => {
            const normalizedHeader = normalizedHeaders[index];
            if (!header.trim() || ignoredHeaderKeys.has(normalizedHeader) || usedEventColumnIndexes.has(index)) return;
            addIssue('warning', `Column "${header}" is not a supported guest field or current event and will be ignored.`, 1, header);
        });
        if (issues.some((issue) => issue.level === 'error')) return {
            ...emptyAnalysis(),
            totalRows: dataRows.length,
        };

        const existingCodes = new Set(weddingData.rsvp.guests.map((guest) => guest.inviteCode));
        const existingIds = new Set(weddingData.rsvp.guests.map((guest) => guest.id));
        const existingByInviteCode = new Map(weddingData.rsvp.guests.map((guest) => [guest.inviteCode.toLowerCase(), guest]));
        const existingByIdentity = new Map<string, WeddingGuest[]>();
        const existingByPhone = new Map<string, WeddingGuest[]>();
        weddingData.rsvp.guests.forEach((guest) => {
            const key = getGuestIdentityKey(guest.guestName, guest.phone);
            existingByIdentity.set(key, [...(existingByIdentity.get(key) ?? []), guest]);
            const phoneKey = getGuestPhoneIdentity(guest.phone);
            if (phoneKey) existingByPhone.set(phoneKey, [...(existingByPhone.get(phoneKey) ?? []), guest]);
        });
        const importedIdentityRows = new Map<string, number>();
        const importedPhoneRows = new Map<string, number>();
        const importedInviteCodeRows = new Map<string, number>();
        const guests: WeddingGuest[] = [];
        const phoneNormalizations: Array<{ row: number; input: string; canonical: string }> = [];
        let preservedGuests = 0;

        dataRows.forEach((row, rowIndex) => {
            const displayRow = rowIndex + 2;
            let rowHasError = false;
            const addRowIssue = (level: GuestCsvIssueLevel, message: string, column?: string, value?: string) => {
                if (level === 'error') rowHasError = true;
                addIssue(level, message, displayRow, column, value);
            };
            if (row.length > headers.length) {
                addRowIssue('error', `This row has ${row.length} values but the header has ${headers.length} columns.`);
            }

            const guestName = row[headerIndex('guestName')]?.trim() ?? '';
            const rawPhone = row[headerIndex('phone')]?.trim() ?? '';
            const category = row[headerIndex('category')]?.trim() ?? '';
            const familySizeValue = row[familySizeIndex]?.trim() ?? '';
            const parsedFamilySize = Number(familySizeValue);
            const familySize = Number.isInteger(parsedFamilySize) ? parsedFamilySize : 0;
            const phoneValidation = validateGuestPhone(rawPhone);

            if (!guestName) addRowIssue('error', 'Guest or family name is required.', 'guestName', guestName);
            else if (guestName.length > guestCsvGuestNameMaxLength) addRowIssue('error', `Keep the guest name within ${guestCsvGuestNameMaxLength} characters.`, 'guestName', guestName);
            if (!rawPhone) addRowIssue('error', 'Phone is required.', 'phone');
            else if (rawPhone.length > guestCsvPhoneMaxLength) addRowIssue('error', `Keep the phone value within ${guestCsvPhoneMaxLength} characters.`, 'phone', rawPhone);
            else if (phoneValidation.error) addRowIssue('error', phoneValidation.error, 'phone', rawPhone);
            if (category.length > guestCsvCategoryMaxLength) addRowIssue('error', `Keep category within ${guestCsvCategoryMaxLength} characters.`, 'category', category);
            if (!familySizeValue || familySize < 1 || familySize > MAX_GUEST_FAMILY_SIZE) {
                addRowIssue('error', `Family Size must be a whole number between 1 and ${MAX_GUEST_FAMILY_SIZE}.`, 'familySize', familySizeValue);
            }

            const usableFamilySize = familySize >= 1 && familySize <= MAX_GUEST_FAMILY_SIZE ? familySize : 1;
            const parsedEventSelections = eventColumns.map((column) => {
                const eventValue = column.statusIndex >= 0 ? (row[column.statusIndex] ?? '').trim() : '';
                const inviteeValue = column.inviteeIndex >= 0 ? (row[column.inviteeIndex] ?? '').trim() : '';
                const normalizedEventValue = eventValue.toLowerCase();
                const normalizedInviteeValue = inviteeValue.toLowerCase();
                const isLegacyTwoColumnFormat = column.inviteeIndex >= 0;
                const isAllValue = (value: string) => ['all', 'everyone', 'family', 'full', 'yes', 'y', 'true'].includes(value);
                const parseInviteeCount = (value: string) => {
                    if (!value || notInvitedCsvValues.has(value)) return 0;
                    if (isAllValue(value)) return usableFamilySize;
                    const parsedCount = Number(value);
                    if (!Number.isInteger(parsedCount) || parsedCount < 0 || parsedCount > usableFamilySize) {
                        addRowIssue('error', `Use 0, All, or a whole number between 1 and ${usableFamilySize}.`, column.eventName, value);
                        return 0;
                    }
                    return parsedCount;
                };

                let eventInvitees = 0;
                let displayMode: InviteeCountDisplayMode = 'number';
                if (isLegacyTwoColumnFormat) {
                    const hasStatusYes = invitedCsvValues.has(normalizedEventValue);
                    const hasStatusNo = notInvitedCsvValues.has(normalizedEventValue);
                    const inviteeValueSelectsEvent = Boolean(inviteeValue) && !notInvitedCsvValues.has(normalizedInviteeValue);
                    if (!hasStatusYes && (hasStatusNo || !inviteeValueSelectsEvent)) return null;
                    eventInvitees = inviteeValue ? parseInviteeCount(normalizedInviteeValue) : usableFamilySize;
                    displayMode = inviteeValue && !isAllValue(normalizedInviteeValue) ? 'number' : 'all';
                } else {
                    eventInvitees = parseInviteeCount(normalizedEventValue);
                    displayMode = isAllValue(normalizedEventValue) ? 'all' : 'number';
                }
                return eventInvitees > 0 ? { eventId: column.eventId, invitedCount: eventInvitees, displayMode } : null;
            }).filter((selection): selection is { eventId: string; invitedCount: number; displayMode: InviteeCountDisplayMode } => Boolean(selection));

            if (!parsedEventSelections.length) addRowIssue('error', 'Select at least one invited event using All or an invitee number.', 'events');

            const canonicalPhone = phoneValidation.canonicalPhone || rawPhone;
            if (phoneValidation.canonicalPhone && phoneValidation.canonicalPhone !== rawPhone) {
                phoneNormalizations.push({ row: displayRow, input: rawPhone, canonical: phoneValidation.canonicalPhone });
            }
            const identityKey = getGuestIdentityKey(guestName, canonicalPhone);
            const previousIdentityRow = importedIdentityRows.get(identityKey);
            if (previousIdentityRow) addRowIssue('error', `Duplicates row ${previousIdentityRow} with the same guest name and phone.`, 'guestName', guestName);
            else importedIdentityRows.set(identityKey, displayRow);
            const phoneKey = getGuestPhoneIdentity(canonicalPhone);
            const previousPhoneRow = importedPhoneRows.get(phoneKey);
            if (phoneKey && previousPhoneRow && !previousIdentityRow) {
                addRowIssue('warning', `Uses the same normalized phone as row ${previousPhoneRow}. Shared family numbers are allowed, but verify this is intentional.`, 'phone', canonicalPhone);
            } else if (phoneKey) {
                importedPhoneRows.set(phoneKey, displayRow);
            }

            const suppliedInviteCode = row[headerIndex('inviteCode')]?.trim() ?? '';
            if (suppliedInviteCode) {
                const normalizedCode = suppliedInviteCode.toLowerCase();
                const previousCodeRow = importedInviteCodeRows.get(normalizedCode);
                if (previousCodeRow) addRowIssue('error', `Invite code duplicates row ${previousCodeRow}.`, 'inviteCode', suppliedInviteCode);
                else importedInviteCodeRows.set(normalizedCode, displayRow);
            }

            const codeMatch = suppliedInviteCode ? existingByInviteCode.get(suppliedInviteCode.toLowerCase()) : undefined;
            const identityMatches = existingByIdentity.get(identityKey) ?? [];
            const identityMatch = identityMatches.length === 1 ? identityMatches[0] : undefined;
            const matchedGuest = codeMatch ?? identityMatch;
            const phoneMatches = existingByPhone.get(phoneKey) ?? [];
            if (mode === 'append' && matchedGuest) {
                addRowIssue('error', 'This guest already exists. Remove the row or use Replace mode to update the existing guest.', 'guestName', guestName);
            }
            if (mode === 'append' && !matchedGuest && phoneMatches.length > 0) {
                addRowIssue('warning', `This phone is already used by ${phoneMatches[0].guestName || 'another guest'}. Shared family numbers are allowed, but verify this is intentional.`, 'phone', canonicalPhone);
            }
            if (mode === 'replace' && !codeMatch && suppliedInviteCode) {
                addRowIssue('warning', 'This invite code is not part of the current wedding, so a new personalized link will be generated.', 'inviteCode', suppliedInviteCode);
            }
            if (mode === 'replace' && !codeMatch && identityMatches.length > 1) {
                addRowIssue('warning', 'Multiple existing guests share this name and phone, so their existing personalized link cannot be matched safely.', 'guestName', guestName);
            }

            if (rowHasError) return;
            let guestId = matchedGuest?.id ?? `guest-${Date.now()}-${rowIndex + 1}`;
            while (existingIds.has(guestId) && guestId !== matchedGuest?.id) {
                guestId = `guest-${Date.now()}-${rowIndex + 1}-${Math.random().toString(36).slice(2, 5)}`;
            }
            existingIds.add(guestId);
            const inviteCode = matchedGuest?.inviteCode ?? createUniqueInviteCode(existingCodes);
            if (matchedGuest) preservedGuests += 1;
            guests.push({
                id: guestId,
                guestName,
                phone: canonicalPhone,
                invitedCount: usableFamilySize,
                category,
                inviteCode,
                invitedEventIds: parsedEventSelections.map((selection) => selection.eventId),
                invitedEventCounts: Object.fromEntries(parsedEventSelections.map((selection) => [selection.eventId, selection.invitedCount])),
                invitedEventDisplayModes: Object.fromEntries(parsedEventSelections.map((selection) => [selection.eventId, selection.displayMode])),
            });
        });

        const importedPeople = guests.reduce((total, guest) => total + guest.invitedCount, 0);
        const resultingGuestEntries = mode === 'replace' ? guests.length : weddingData.rsvp.guests.length + guests.length;
        const resultingPeople = mode === 'replace' ? importedPeople : guestSummary.totalPeople + importedPeople;
        if (resultingGuestEntries > guestRecordLimit) addIssue('error', `This import would create ${resultingGuestEntries.toLocaleString()} guest entries, above the ${guestRecordLimit.toLocaleString()} limit.`);
        if (resultingPeople > inviteeLimit) addIssue('error', `This import would create ${resultingPeople.toLocaleString()} people, above the ${inviteeLimit.toLocaleString()} limit.`);

        return {
            fileName: file.name,
            guests,
            issues,
            totalRows: dataRows.length,
            validRows: guests.length,
            resultingGuestEntries,
            resultingPeople,
            preservedGuests,
            phoneNormalizations,
        };
    };

    const analyzeGuestCsvFile = async (file: File, mode: CsvImportMode = guestImportMode) => {
        setIsGuestCsvAnalyzing(true);
        setGuestCsvAnalysis(null);
        setGuestCsvImportMessage('');
        setGuestImportWarnings([]);
        try {
            setGuestCsvAnalysis(await buildGuestCsvAnalysis(file, mode));
        } catch (error) {
            setGuestCsvAnalysis({
                fileName: file.name,
                guests: [],
                issues: [{ level: 'error', message: error instanceof Error ? error.message : 'The CSV could not be read.' }],
                totalRows: 0,
                validRows: 0,
                resultingGuestEntries: weddingData.rsvp.guests.length,
                resultingPeople: guestSummary.totalPeople,
                preservedGuests: 0,
                phoneNormalizations: [],
            });
        } finally {
            setIsGuestCsvAnalyzing(false);
        }
    };

    const importGuestCsvFile = async (file: File) => {
        if (!file || guestCsvImportInFlightRef.current || pendingGuestDeletionIds.current.size) return;
        if (isSaveInFlightRef.current || guestAutosaveInFlightRef.current.size || dirtyGuestIdsRef.current.size) {
            setGuestImportWarnings(['Save any guest edits before importing a CSV. Your selected file is still available.']);
            return;
        }
        const activeAnalysis = guestCsvAnalysis?.fileName === file.name ? guestCsvAnalysis : null;
        const blockingIssueCount = activeAnalysis?.issues.filter((issue) => issue.level === 'error').length ?? 0;
        if (!activeAnalysis || blockingIssueCount > 0) {
            setGuestImportWarnings(['Validate the selected CSV and resolve all blocking errors before importing.']);
            return;
        }
        if (guestImportMode === 'replace') {
            const guestsRemoved = Math.max(0, weddingData.rsvp.guests.length - activeAnalysis.preservedGuests);
            const confirmed = window.confirm(
                `Replace ${weddingData.rsvp.guests.length.toLocaleString()} current guest entries with ${activeAnalysis.validRows.toLocaleString()} validated rows? `
                + `${activeAnalysis.preservedGuests.toLocaleString()} existing guest link${activeAnalysis.preservedGuests === 1 ? '' : 's'} will be preserved. `
                + `${guestsRemoved.toLocaleString()} unmatched current guest${guestsRemoved === 1 ? '' : 's'} and their RSVP history may be removed.`
            );
            if (!confirmed) return;
        }
        if (file.size > MAX_GUEST_CSV_BYTES) {
            setGuestImportWarnings([`CSV files must be 5 MB or smaller. This file is ${(file.size / (1024 * 1024)).toFixed(1)} MB.`]);
            return;
        }

        const parsedCsv = parseCsv(await file.text());
        if (parsedCsv.error) {
            setGuestImportWarnings([parsedCsv.error]);
            return;
        }
        const rows = parsedCsv.rows;
        if (rows.length < 2) {
            setGuestImportWarnings(['CSV must include a header row and at least one guest row.']);
            return;
        }

        const [headers, ...dataRows] = rows;
        const normalizedHeaders = headers.map(normalizeCsvHeader);
        const headerIndex = (name: string) => normalizedHeaders.indexOf(normalizeCsvHeader(name));
        const familySizeIndex = headerIndex('familySize') >= 0 ? headerIndex('familySize') : headerIndex('invitedCount');
        const ignoredHeaderKeys = new Set([...guestCsvBaseHeaders, ...guestCsvMetadataHeaders, ...guestCsvLegacyHeaders].map(normalizeCsvHeader));
        const warnings: string[] = [];
        const usedEventColumnIndexes = new Set<number>();
        const findHeaderIndex = (candidates: string[]) => normalizedHeaders.findIndex((header) => (
            candidates.some((candidate) => normalizeCsvHeader(candidate) === header)
        ));
        const eventColumns = weddingData.events
            .map((event) => {
                const statusIndex = findHeaderIndex([event.eventName, event.id]);
                const inviteeIndex = findHeaderIndex([
                    inviteeCountHeader(event.eventName),
                    `${event.eventName} Count`,
                    `${event.eventName} Invited Count`,
                    inviteeCountHeader(event.id),
                ]);
                if (statusIndex >= 0) usedEventColumnIndexes.add(statusIndex);
                if (inviteeIndex >= 0) usedEventColumnIndexes.add(inviteeIndex);
                if (statusIndex < 0 && inviteeIndex < 0) return null;
                return { statusIndex, inviteeIndex, eventId: event.id, eventName: event.eventName };
            })
            .filter((column): column is { statusIndex: number; inviteeIndex: number; eventId: string; eventName: string } => Boolean(column));

        headers.forEach((header, index) => {
            const normalizedHeader = normalizedHeaders[index];
            if (!header.trim() || ignoredHeaderKeys.has(normalizedHeader) || usedEventColumnIndexes.has(index)) return;
            warnings.push(`Column "${header}" does not match a current event or supported guest field.`);
        });
        const existingCodes = new Set(weddingData.rsvp.guests.map((guest) => guest.inviteCode));
        const existingIds = new Set(weddingData.rsvp.guests.map((guest) => guest.id));

        dataRows.forEach((row, rowIndex) => {
            const displayRow = rowIndex + 2;
            const guestName = row[headerIndex('guestName')]?.trim() ?? '';
            const phone = row[headerIndex('phone')]?.trim() ?? '';
            const category = row[headerIndex('category')]?.trim() ?? '';
            const invitedCountValue = familySizeIndex >= 0 ? row[familySizeIndex]?.trim() ?? '' : '';
            const parsedInvitedCount = invitedCountValue ? Number(invitedCountValue) : 1;
            const invitedCount = Number.isFinite(parsedInvitedCount) && parsedInvitedCount >= 1
                ? Math.floor(parsedInvitedCount)
                : 1;
            const parsedEventSelections = eventColumns.map((column) => {
                const eventValue = column.statusIndex >= 0 ? (row[column.statusIndex] ?? '').trim() : '';
                const normalizedEventValue = eventValue.toLowerCase();
                const inviteeValue = column.inviteeIndex >= 0 ? (row[column.inviteeIndex] ?? '').trim() : '';
                const normalizedInviteeValue = inviteeValue.toLowerCase();
                const isLegacyTwoColumnFormat = column.inviteeIndex >= 0;
                const isAllValue = (value: string) => ['all', 'everyone', 'family', 'full', 'yes', 'y', 'true'].includes(value);
                const parseInviteeCount = (value: string) => {
                    if (!value || notInvitedCsvValues.has(value)) return 0;
                    if (isAllValue(value)) return invitedCount;
                    const parsedEventInvitees = Number(value);
                    if (Number.isFinite(parsedEventInvitees) && parsedEventInvitees >= 0) {
                        return Math.min(Math.floor(parsedEventInvitees), invitedCount);
                    }
                    warnings.push(`Row ${displayRow}: ${column.eventName} should be 0, All, or a number between 1 and ${invitedCount}.`);
                    return 0;
                };

                let eventInvitees = 0;
                let displayMode: InviteeCountDisplayMode = 'number';
                if (isLegacyTwoColumnFormat) {
                    const hasStatusYes = invitedCsvValues.has(normalizedEventValue);
                    const hasStatusNo = notInvitedCsvValues.has(normalizedEventValue);
                    const inviteeValueSelectsEvent = Boolean(inviteeValue) && !notInvitedCsvValues.has(normalizedInviteeValue);
                    const isInvited = hasStatusYes || (!hasStatusNo && inviteeValueSelectsEvent);
                    if (!isInvited) return null;
                    eventInvitees = inviteeValue ? parseInviteeCount(normalizedInviteeValue) : invitedCount;
                    displayMode = inviteeValue && !isAllValue(normalizedInviteeValue) ? 'number' : 'all';
                } else {
                    eventInvitees = parseInviteeCount(normalizedEventValue);
                    displayMode = isAllValue(normalizedEventValue) ? 'all' : 'number';
                }

                if (eventInvitees <= 0) return null;
                return { eventId: column.eventId, invitedCount: eventInvitees, displayMode };
            }).filter((selection): selection is { eventId: string; invitedCount: number; displayMode: InviteeCountDisplayMode } => Boolean(selection));
            const invitedEventIds = parsedEventSelections.map((selection) => selection.eventId);
            const invitedEventCounts = Object.fromEntries(parsedEventSelections.map((selection) => [selection.eventId, selection.invitedCount]));
            const invitedEventDisplayModes = Object.fromEntries(parsedEventSelections.map((selection) => [selection.eventId, selection.displayMode]));

            if (!guestName) warnings.push(`Row ${displayRow}: guestName is missing.`);
            if (!phone) warnings.push(`Row ${displayRow}: phone is missing.`);
            if (invitedCountValue && (!Number.isFinite(parsedInvitedCount) || parsedInvitedCount < 1)) {
                warnings.push(`Row ${displayRow}: familySize is invalid.`);
            }
            if (!invitedEventIds.length) warnings.push(`Row ${displayRow}: no invited events selected.`);

            let guestId = `guest-${Date.now()}-${rowIndex + 1}`;
            while (existingIds.has(guestId)) {
                guestId = `guest-${Date.now()}-${rowIndex + 1}-${Math.random().toString(36).slice(2, 5)}`;
            }
            existingIds.add(guestId);

            return {
                id: guestId,
                guestName,
                phone,
                invitedCount,
                category,
                inviteCode: createUniqueInviteCode(existingCodes),
                invitedEventIds,
                invitedEventCounts,
                invitedEventDisplayModes,
            };
        });

        const importedGuests = activeAnalysis.guests;
        const importedPeople = importedGuests.reduce((total, guest) => total + normalizeInvitedCount(guest.invitedCount), 0);
        const resultingGuestEntries = guestImportMode === 'replace'
            ? importedGuests.length
            : weddingData.rsvp.guests.length + importedGuests.length;
        const resultingPeople = guestImportMode === 'replace'
            ? importedPeople
            : guestSummary.totalPeople + importedPeople;
        const capacityErrors: string[] = [];
        const oversizedRows = importedGuests
            .map((guest, index) => ({ guest, row: index + 2 }))
            .filter(({ guest }) => normalizeInvitedCount(guest.invitedCount) > MAX_GUEST_FAMILY_SIZE);

        if (oversizedRows.length) {
            capacityErrors.push(`${oversizedRows.length} row${oversizedRows.length === 1 ? '' : 's'} exceed the maximum Family Size of ${MAX_GUEST_FAMILY_SIZE}.`);
        }
        if (resultingGuestEntries > guestRecordLimit) {
            capacityErrors.push(`This import would create ${resultingGuestEntries.toLocaleString()} guest entries, above the ${guestRecordLimit.toLocaleString()} limit.`);
        }
        if (resultingPeople > inviteeLimit) {
            capacityErrors.push(`This import would create ${resultingPeople.toLocaleString()} people, above the ${inviteeLimit.toLocaleString()} limit.`);
        }
        if (capacityErrors.length) {
            setGuestImportWarnings([...capacityErrors, ...warnings]);
            return;
        }
        guestCsvImportInFlightRef.current = true;
        setIsGuestCsvImporting(true);
        setGuestCsvImportMessage('');
        setGuestImportWarnings([]);
        try {
        if (supabaseWeddingId) {
            const result = await importSupabaseGuests(supabaseWeddingId, importedGuests, guestImportMode, weddingData.events);
            if (result.error) {
                console.warn('Could not import CSV', result.detail || result.error);
                setGuestImportWarnings([...warnings, `${result.error}${isAdminMode ? adminRlsHint : ''}`]);
                return;
            }
            // The transactional import returns the complete saved list. Use it
            // if the follow-up refresh fails, so users do not import twice.
            const refreshed = await loadSupabaseWeddingBundle(supabaseWeddingId, {
                includeGuests: true,
                client: authenticatedDataClient ?? undefined,
            }).catch(() => ({ wedding: null }));
            const savedGuests = refreshed.wedding?.rsvp.guests ?? result.guests;
            if (savedGuests) {
                const currentWedding = weddingDataRef.current;
                const preservedDirtyIds = new Set(dirtyGuestIdsRef.current);
                const nextWedding = {
                    ...currentWedding,
                    rsvp: { ...currentWedding.rsvp, guests: mergeAuthoritativeGuests(
                        currentWedding.rsvp.guests, savedGuests, preservedDirtyIds
                    ) },
                };
                setWeddingData(nextWedding);
                weddingDataRef.current = nextWedding;
                resetGuestSaveTracking(savedGuests, [...preservedDirtyIds]);
                syncDashboardDirtyState();
                setSaveStatus('Guest import saved');
                setSaveError('');
            }
            setGuestImportWarnings([]);
            setSelectedGuestCsvFile(null);
            setGuestCsvAnalysis(null);
            setGuestCsvImportMessage(savedGuests
                ? `${importedGuests.length.toLocaleString()} guest row${importedGuests.length === 1 ? '' : 's'} imported successfully.`
                : 'Import saved. Reopen the guest list to view the latest entries.');
            return;
        }

        updateWeddingData((current) => ({
            ...current,
            rsvp: {
                ...current.rsvp,
                guests: guestImportMode === 'replace'
                    ? importedGuests
                    : [...current.rsvp.guests, ...importedGuests],
            },
        }));
        resetGuestSaveTracking(weddingDataRef.current.rsvp.guests);
        syncDashboardDirtyState();
        setGuestImportWarnings([]);
        setSelectedGuestCsvFile(null);
        setGuestCsvAnalysis(null);
        setGuestCsvImportMessage(`${importedGuests.length.toLocaleString()} guest row${importedGuests.length === 1 ? '' : 's'} imported successfully.`);
        } catch (error) {
            console.warn('Could not import CSV', error);
            setGuestImportWarnings(['Could not confirm the import result. Check the current guest list before trying again.']);
        } finally {
            guestCsvImportInFlightRef.current = false;
            setIsGuestCsvImporting(false);
        }
    };

    const handleGuestCsvImport = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0] ?? null;
        event.target.value = '';
        setSelectedGuestCsvFile(file);
        setGuestCsvAnalysis(null);
        setGuestCsvImportMessage('');
        setGuestImportWarnings([]);
        if (file) {
            void analyzeGuestCsvFile(file);
        }
    };

    const handleGuestImportModeChange = (mode: CsvImportMode) => {
        setGuestImportMode(mode);
        setGuestCsvAnalysis(null);
        setGuestCsvImportMessage('');
        setGuestImportWarnings([]);
        if (selectedGuestCsvFile) void analyzeGuestCsvFile(selectedGuestCsvFile, mode);
    };

    const downloadGuestCsvIssues = () => {
        if (!guestCsvAnalysis?.issues.length) return;
        downloadCsv(`${weddingData.wedding.slug}-guest-import-issues.csv`, [
            ['severity', 'row', 'column', 'submittedValue', 'message'],
            ...guestCsvAnalysis.issues.map((issue) => [
                issue.level,
                issue.row ?? '',
                issue.column ?? '',
                issue.value ?? '',
                issue.message,
            ]),
        ]);
    };

    const exportRsvpCsv = () => {
        const rows: Array<Array<string | number>> = [[
            'guestName',
            'phone',
            'category',
            'familySize',
            'eventName',
            'rsvpStatus',
            'attendingCount',
            'mealPreference',
            'updatedAt',
        ]];

        weddingData.rsvp.guests.forEach((guest) => {
            guest.invitedEventIds.forEach((eventId) => {
                const weddingEvent = weddingData.events.find((eventItem) => eventItem.id === eventId);
                const response = rsvpAnalytics.responseByGuestEvent.get(`${guest.id}:${eventId}`);
                const invitedCount = getGuestEventInvitedCount(guest, eventId);
                rows.push([
                    guest.guestName,
                    guest.phone,
                    guest.category,
                    guest.invitedCount,
                    weddingEvent?.eventName ?? eventId,
                    response?.status || 'pending',
                    response?.status === 'yes' ? getConfirmedRsvpCount(response.attendingCount, invitedCount) : response?.status === 'no' ? 0 : '',
                    guest.mealPreference || response?.mealPreference || '',
                    response?.updatedAt || '',
                ]);
            });
        });

        downloadCsv(`${weddingData.wedding.slug}-rsvp-responses.csv`, rows);
    };

    const updateHero = <Key extends keyof SampleWeddingData['hero']>(
        key: Key,
        value: SampleWeddingData['hero'][Key]
    ) => {
        updateWeddingData((current) => ({
            ...current,
            hero: {
                ...current.hero,
                [key]: value,
            },
        }));
    };

    const applyMusic = (audioSrc: string) => {
        const selectedMusic = musicOptions.find((option) => option.value === audioSrc);
        updateWeddingData((current) => ({
            ...current,
            music: {
                ...current.music,
                audioSrc,
                title: selectedMusic?.label ?? current.music.title,
            },
        }));
    };

    const handlePaymentVerificationRequest = async () => {
        if (paymentVerificationInFlight.current) return;
        paymentVerificationInFlight.current = true;
        setIsRequestingVerification(true);
        setSaveError('');
        setSaveErrorDetail('');
        setSaveStatus('Requesting payment verification...');
        try {
            let paymentStatus: SampleWeddingData['wedding']['paymentStatus'] = 'manual_pending';
            if (supabaseWeddingId) {
                const result = await updateWeddingPaymentStatus({
                    weddingId: supabaseWeddingId,
                    paymentStatus: 'manual_pending',
                });
                if (result.error || !result.paymentStatus) {
                    setSaveStatus('');
                    setSaveErrorDetail(result.error ?? '');
                    setSaveError('Could not request payment verification. Please try again.');
                    return;
                }
                paymentStatus = result.paymentStatus;
            }

            const nextWedding: SampleWeddingData = {
                ...weddingDataRef.current,
                wedding: { ...weddingDataRef.current.wedding, paymentStatus },
            };
            weddingDataRef.current = nextWedding;
            setWeddingData(nextWedding);
            syncDashboardDirtyState();
            setSaveStatus(paymentStatus === 'paid'
                ? 'Payment is already verified.'
                : 'Verification request submitted. We will review your payment and make the website live within 24-48 hours.');
        } finally {
            paymentVerificationInFlight.current = false;
            setIsRequestingVerification(false);
        }
    };

    const toggleGuestSelection = (guestId: string) => {
        setSelectedGuestIds((current) => (
            current.includes(guestId)
                ? current.filter((id) => id !== guestId)
                : [...current, guestId]
        ));
    };

    const toggleAllVisibleGuests = () => {
        const visibleIds = paginatedGuestRows.map(({ guest }) => guest.id);
        setSelectedGuestIds((current) => (
            areAllVisibleGuestsSelected
                ? current.filter((id) => !visibleIds.includes(id))
                : Array.from(new Set([...current, ...visibleIds]))
        ));
    };

    const deleteSelectedGuests = async () => {
        if (pendingGuestDeletionIds.current.size || isSaveInFlightRef.current || guestCsvImportInFlightRef.current) return;
        const selectedIds = new Set(selectedGuestIds.map(resolveGuestAutosaveId));
        const guestIds = weddingDataRef.current.rsvp.guests.filter((guest) => selectedIds.has(guest.id)).map((guest) => guest.id);
        if (!guestIds.length) return;
        const label = `${guestIds.length} guest${guestIds.length === 1 ? '' : 's'}`;
        if (!window.confirm(`Delete ${label}?`)) return;

        pendingGuestDeletionIds.current = new Set(guestIds);
        setIsDeletingGuests(true);
        const deletion = guestSaveQueueRef.current.then(async () => {
            // The preceding autosave may have replaced the temporary ID with a database ID.
            const resolvedIds = guestIds.map(resolveGuestAutosaveId);
            if (supabaseWeddingId) {
                const result = await deleteSupabaseGuests(supabaseWeddingId, resolvedIds, {
                    client: authenticatedDataClient ?? undefined,
                });
                if (result.error) {
                    setSaveError(`${result.error}${isAdminMode ? adminRlsHint : ''}`);
                    setSaveErrorDetail(result.detail || result.error);
                    return;
                }
            }

            const deletedIds = new Set([...guestIds, ...resolvedIds]);
            for (const [sourceId, savedId] of guestAutosaveAliasesRef.current) {
                if (deletedIds.has(savedId)) {
                    deletedIds.add(sourceId);
                    guestAutosaveAliasesRef.current.delete(sourceId);
                }
            }
            for (const id of deletedIds) {
                dirtyGuestIdsRef.current.delete(id);
                guestAutosaveErrorsRef.current.delete(id);
                guestAutosaveVersionsRef.current.delete(id);
                savedGuestSnapshotsRef.current.delete(id);
            }
            const currentWedding = weddingDataRef.current;
            const nextWedding = {
                ...currentWedding,
                rsvp: { ...currentWedding.rsvp, guests: currentWedding.rsvp.guests.filter((guest) => !deletedIds.has(guest.id)) },
            };
            weddingDataRef.current = nextWedding;
            setWeddingData(nextWedding);
            setGuestSaveStateById((current) => Object.fromEntries(Object.entries(current).filter(([id]) => !deletedIds.has(id))));
            setSelectedGuestIds((current) => current.filter((id) => !deletedIds.has(id)));
            setExpandedGuestId((current) => current && deletedIds.has(current) ? null : current);
            setEditingGuestField((current) => current && deletedIds.has(current.guestId) ? null : current);
            if (supabaseWeddingId) setGuestMessageHistoryVersion((version) => version + 1);
            syncDashboardDirtyState();
            setSaveStatus(`Deleted ${label}`);
            if (guestAutosaveErrorsRef.current.size === 0) {
                setSaveError('');
                setSaveErrorDetail('');
            }
        });
        guestSaveQueueRef.current = deletion.catch(() => undefined);
        try {
            await deletion;
        } catch (error) {
            setSaveError('Could not delete the selected guests. Please retry.');
            setSaveErrorDetail(error instanceof Error ? error.message : String(error));
        } finally {
            pendingGuestDeletionIds.current.clear();
            setIsDeletingGuests(false);
        }
    };

    const applyRevealAnimation = (option: (typeof revealAnimationOptions)[number]) => {
        if (option.disabled) return;
        updateWeddingData((current) => ({
            ...current,
            hero: {
                ...current.hero,
                revealStyle: option.revealStyle,
                videoSrc: option.videoSrc,
                posterSrc: option.posterSrc,
                revealImageShowAtSeconds: option.revealImageShowAtSeconds,
                heroFadeAtSeconds: option.heroFadeAtSeconds,
            },
        }));
    };

    const applyRevealedImage = (option: (typeof revealedImageOptions)[number]) => {
        updateWeddingData((current) => ({
            ...current,
            hero: {
                ...current.hero,
                revealImageSrc: option.imageSrc,
                revealImageType: option.imageType,
                revealImageAlt: option.altText,
            },
        }));
    };

    const applyStoryImage = (option: (typeof storyImageOptions)[number]) => {
        updateWeddingData((current) => ({
            ...current,
            couple: {
                ...current.couple,
                backgroundImageSrc: option.imageSrc,
                imageAlt: option.altText,
            },
        }));
    };

    const handleLogout = async () => {
        if (hasUnsavedChangesRef.current && !window.confirm('You have unsaved changes. Sign out and discard these edits?')) return;
        const result = await signOut();
        if (result.error) {
            setSaveError('Could not sign out. Your current work is still available. Please try again.');
            return;
        }
        clearDashboardDraft(dashboardDraftStorageKey);
        window.localStorage.removeItem(mockDashboardDraftStorageKey);
        window.location.href = '/login';
    };

    const guestSaveStates = Object.values(guestSaveStateById);
    const { complete: completeReplies, partial: partialReplies, noReply } = rsvpAnalytics.replyProgress;
    const guestEntriesWithEvents = completeReplies + partialReplies + noReply;
    const guestEntriesAwaitingReplies = partialReplies + noReply;
    const pendingRsvpEvent = weddingData.events.find(({ id }) => id === pendingRsvpEventId);
    const isSavingGuests = guestSaveStates.some(({ phase }) => phase === 'saving');
    const isOnlySavingGuests = isSavingGuests
        && guestSaveStates.every(({ phase }) => phase === 'saving' || phase === 'saved')
        && getWeddingContentDraftSignature(weddingData) === savedWeddingContentSignatureRef.current;
    const whatsAppPreviewGuest = activeTab === 'whatsapp-templates'
        ? weddingData.rsvp.guests.find(guest => guest.inviteCode && guest.guestName.trim())
        : undefined;

    return (
        <main className="dashboard-page">
            <aside className="dashboard-sidebar">
                <div className="workspace-identity">
                    <a className="workspace-brand" href={isAdminMode ? "/admin" : "/"}>Shaadi Nyota</a>
                    {isAdminMode && <a className="workspace-breadcrumb" href="/admin">Weddings</a>}
                    <h1>{weddingData.couple.displayName || title}</h1>
                    <span className={'dashboard-live-status status-' + websiteActivationState}>
                        <WebsiteActivationIcon state={websiteActivationState} size={14} /> {websiteActivationLabels[websiteActivationState]}
                    </span>
                </div>
                <nav className="dashboard-tabs" aria-label="Wedding workspace">
                    {dashboardTabGroups.map((group) => {
                        const first = group.tabs[0].id;
                        const isLocked = (first === 'guests' && !hasDashboardGuestAccess) || (first === 'rsvp' && !hasDashboardRsvpAccess);
                        return (
                            <button key={group.label} type="button" aria-label={group.label} className={activeDashboardGroup === group ? "active" : ""}
                                aria-current={activeDashboardGroup === group ? "page" : undefined} onClick={() => navigateToDashboardTab(first)}>
                                <group.icon size={18} strokeWidth={1.8} aria-hidden="true" />
                                <span className="workspace-nav-label">{group.label}</span>
                                {group.shortLabel && <span className="workspace-nav-short">{group.shortLabel}</span>}
                                {isLocked && <LockKeyhole className="workspace-nav-lock" size={13} aria-label="Pro plan" />}
                            </button>
                        );
                    })}
                </nav>
                {isConfigured && (
                    <details className="workspace-account">
                        <summary><Settings2 size={17} aria-hidden="true" /> Account</summary>
                        {user?.email && <small>{user.email}</small>}
                        <button type="button" onClick={openWorkspaceBilling}>Plan & billing</button>
                        <button type="button" onClick={handleLogout}>Sign out</button>
                    </details>
                )}
            </aside>

            <section className="dashboard-content">
                <header className="workspace-toolbar">
                    <div className="workspace-save-status" data-state={hasUnsavedChanges ? "unsaved" : "saved"} role="status">
                        {isSavingDashboard ? "Saving…" : isDeletingGuests ? "Deleting guests…" : isOnlySavingGuests ? "Saving guests…" : hasUnsavedChanges ? "Changes to save" : "Saved"}
                        {saveStatus && !hasUnsavedChanges && !isDeletingGuests && <small>{saveStatus}</small>}
                    </div>
                    <div className="workspace-toolbar-actions">
                        {hasUnsavedChanges && !isOnlySavingGuests && <button className="dashboard-primary-btn secondary" type="button" disabled={isSavingDashboard || isSavingGuests || isDeletingGuests} onClick={handleResetDraft}>{discardUnsavedChangesLabel}</button>}
                        {(isWebsiteEditor || (hasUnsavedChanges && !isOnlySavingGuests)) && (
                            <button className="dashboard-primary-btn" type="button" disabled={isSavingDashboard || isOnlySavingGuests || isDeletingGuests || !hasUnsavedChanges} onClick={handleSaveDraft}>{isSavingDashboard ? "Saving…" : "Save changes"}</button>
                        )}
                        {activeTab === "preview" ? (
                            <button className="dashboard-primary-btn secondary" type="button" onClick={() => navigateToDashboardTab(returnFromPreview.current)}>Back to workspace</button>
                        ) : (
                            <button className="dashboard-primary-btn secondary" type="button" onClick={openDashboardPreview}>Preview website</button>
                        )}
                        {!isAdminMode && (
                            <a className="dashboard-primary-btn secondary workspace-support-link"
                                href={buildPaymentWhatsAppUrl(`Hi Shaadi Nyota! I need help with my wedding website (${weddingData.couple.displayName || weddingData.wedding.slug}).`)}
                                target="_blank" rel="noopener noreferrer">
                                <MessageCircle size={16} aria-hidden="true" /> WhatsApp support
                            </a>
                        )}
                    </div>
                </header>
                {saveError && <div className="workspace-error" role="alert">{saveError}{showTechnicalSaveDetail && <details><summary>Technical details</summary>{saveErrorDetail}</details>}</div>}
                {authNotice && !supabaseWeddingId && <p className="dashboard-auth-notice">{authNotice}</p>}
                {activeDashboardGroup && activeDashboardGroup.tabs.length > 1 && (
                    <nav className="workspace-subnav" aria-label={activeDashboardGroup.label + " sections"}>
                        {activeDashboardGroup.tabs.map((tab) => (
                            <button key={tab.id} type="button" aria-current={activeTab === tab.id ? "page" : undefined}
                                onClick={() => navigateToDashboardTab(tab.id)}>{tab.label}</button>
                        ))}
                    </nav>
                )}
                {activeTab === 'overview' && (
                    <div className="dashboard-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Overview</p>
                                <h2>{weddingData.couple.displayName}</h2>
                            </div>

                        </div>
                        <section className="workspace-overview">
                            <div>
                                <h3>{websiteActivationLabels[websiteActivationState]}</h3>
                                <p>{websiteActivationDescriptions[websiteActivationState]}</p>
                            </div>
                            {isWeddingWebsiteLive ? (
                                <div className="workspace-toolbar-actions"><a className="dashboard-primary-btn" href={weddingWebsiteUrl} target="_blank" rel="noreferrer">Open website</a>
                                    <button className="dashboard-primary-btn secondary" type="button" onClick={copyWeddingWebsiteUrl}>Copy website link</button></div>
                            ) : (
                                <button className="dashboard-primary-btn" type="button" onClick={websiteActivationState === "unpaid" ? () => navigateToDashboardTab("opening-reveal") : openWorkspaceBilling}>
                                    {websiteActivationState === "unpaid" ? "Continue editing" : "View plan & billing"}
                                </button>
                            )}
                        </section>
                        <details id="workspace-billing" className="workspace-fold" open={websiteActivationState === 'unpaid' || undefined}>
                            <summary>Plan & billing <span>{getPackageDisplayLabel(weddingData.wedding.packageType)} · {paymentStatusLabels[weddingData.wedding.paymentStatus]}</span></summary>
                            {((paddle.data?.purchase?.state === 'available' && paddle.data.quote?.country) || paddle.errorCode === 'billing_country_required') && (
                                <BillingCountry country={paddle.data?.quote?.country} disabled={paddle.busy} onChange={paddle.setBillingCountry} />
                            )}
                            {paddle.activeMessage && <PaymentProgress className="dashboard-note">{paddle.activeMessage}</PaymentProgress>}
                            {paddle.checking ? <PaymentProgress className="dashboard-note">Checking payment options…</PaymentProgress> : (
                                <>
                                    {!paddle.data && paddle.error ? (
                                        <section className="manual-payment-card" role="alert">
                                            <p>Could not check your payment options. Refresh payment status before paying.</p>
                                            <button type="button" className="dashboard-primary-btn secondary" onClick={paddle.refresh}>Refresh payment status</button>
                                        </section>
                                    ) : (
                                        <>
                                            {!paddle.data?.purchase && <ManualPaymentCard packageType={weddingData.wedding.packageType} paymentStatus={weddingData.wedding.paymentStatus}
                                                whatsAppContext={paymentWhatsAppContext} onRequestVerification={handlePaymentVerificationRequest}
                                                isRequestingVerification={isRequestingVerification} />}
                                            {weddingData.wedding.packageType === 'rsvp' && weddingData.wedding.paymentStatus === 'paid' && (
                                                <p className="dashboard-note">Want to change to Basic? <a href={buildDowngradeWhatsAppUrl(paymentWhatsAppContext)} target="_blank" rel="noreferrer">Contact support</a> to review your plan.</p>
                                            )}
                                            {[paddle.data?.purchase, paddle.data?.upgrade].filter((payment) => Boolean(payment)).map((payment) => payment && (
                                                <PaddleLivePayment key={payment.purpose + ':' + payment.currency + ':' + payment.amount} payment={payment} busy={paddle.busy}
                                                    error={paddle.errorPurpose && paddle.errorPurpose !== payment.purpose ? '' : paddle.error}
                                                    errorCode={paddle.errorPurpose === payment.purpose ? paddle.errorCode : undefined}
                                                    restrictedTest={paddle.data?.restrictedTest}
                                                    quote={paddle.data?.quote}
                                                    changePlan={payment.purpose === 'purchase' && paddle.data?.canChangePlan ? paddle.changePlan : undefined}
                                                    planChangeError={paddle.errorPurpose ? '' : paddle.error}
                                                    clearError={paddle.clearError} hasUnsavedChanges={hasUnsavedChanges || isSavingDashboard}
                                                    openCheckout={paddle.openCheckout} applyDiscount={paddle.applyDiscount} refresh={paddle.refresh} />
                                            ))}
                                            {showPlanUpgrade && !onlineBilling && <RsvpUpgradeCard whatsAppContext={paymentWhatsAppContext} />}
                                        </>
                                    )}
                                </>
                            )}
                        </details>
                        {validationCount > 0 && (
                            <div className="validation-summary" role="alert">
                                <strong>{validationCount} validation warning{validationCount === 1 ? '' : 's'} need attention.</strong>
                                <ul>
                                    {validationDetails.slice(0, 8).map((detail) => <li key={detail}>{detail}</li>)}
                                </ul>
                                {validationDetails.length > 8 && (
                                    <p>{validationDetails.length - 8} additional warning{validationDetails.length - 8 === 1 ? '' : 's'} appear in the related editor fields.</p>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {activeTab === 'link-preview' && (
                    <div className="dashboard-panel link-preview-panel">
                        <div className="dashboard-panel-header"><h2>Link preview</h2><p>Choose the image and text guests see when you share your wedding website, a guest invitation or a group invitation.</p></div>
                        <div className="link-preview-layout">
                            <section className="link-preview-fields" aria-label="Link card settings">
                                <TextField label="Card title" value={weddingData.whatsapp.previewTitle} onChange={(value) => updateLinkPreview('previewTitle', value)} />
                                <TextField label="Card description" value={weddingData.whatsapp.previewDescription} multiline rows={3} onChange={(value) => updateLinkPreview('previewDescription', value)} />
                                <SectionBackgroundPicker label="Card image" value={weddingData.whatsapp.previewImageSrc} onChange={(src) => updateLinkPreview('previewImageSrc', src)}
                                    uploadedMedia={weddingMedia} pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                    isMediaUploading={mediaUploadingSection === 'whatsapp'} isMediaLoading={isWeddingMediaLoading}
                                    mediaSetupRequired={weddingMediaSetupRequired} mediaUploadDisabled={!supabaseWeddingId}
                                    onUploadMedia={(file) => void uploadWeddingImage(file, 'whatsapp', (src) => updateLinkPreview('previewImageSrc', src))}
                                    onDeleteMedia={(asset) => void removeWeddingMediaAsset(asset)} isMediaInUse={isWeddingMediaInUse} />
                                {!weddingData.whatsapp.previewImageSrc && <p className="link-preview-note">Uses the opening image when one is set. Otherwise, the Shaadi Nyota logo appears.</p>}
                            </section>
                            <LinkSharePreview wedding={weddingData} />
                        </div>
                        <section className="link-preview-address" aria-labelledby="link-preview-address-heading">
                            <h3 id="link-preview-address-heading">Website details</h3>
                            <p>{websiteAddressLocked ? 'Your website address is protected to keep all previously shared invitations working.' : 'Choose your website address before publishing. It will be protected after publication.'} The page title appears in the browser tab and is used if the card title is blank.</p>
                            <div className="form-grid">
                                <TextField label="Website address" value={weddingData.wedding.slug} error={validation.slug} readOnly={websiteAddressLocked} onChange={(value) => updateWeddingShellField('slug', value.toLowerCase())} />
                                <TextField label="Page title" value={weddingData.wedding.pageTitle} onChange={(value) => updateWeddingShellField('pageTitle', value)} />
                            </div>
                        </section>
                    </div>
                )}

                {activeTab === 'whatsapp-templates' && (
                    <div className="dashboard-panel">
                        <div className="dashboard-panel-header">
                            <h2>WhatsApp messages</h2>
                            <p>Set the invitation and reminder text that opens when you share a guest’s link on WhatsApp.</p>
                        </div>
                        {hasDashboardGuestAccess ? (
                            <WhatsAppMessageEditor messages={weddingData.whatsapp}
                                previewValues={{
                                    guestName: whatsAppPreviewGuest?.guestName.trim() || 'Priya and family',
                                    coupleName: weddingData.couple.displayName,
                                    brideName: weddingData.couple.brideName,
                                    groomName: weddingData.couple.groomName,
                                    inviteLink: whatsAppPreviewGuest ? getGuestInviteUrl(whatsAppPreviewGuest)
                                        : `${window.location.origin}/${weddingData.wedding.slug}/invite/example`,
                                }}
                                onChange={(field, value) => updateWeddingData(current => ({
                                    ...current, whatsapp: { ...current.whatsapp, [field]: value },
                                }))} />
                        ) : (
                            <p className="dashboard-note">Message templates are available with the Pro plan’s personalized guest invitations.</p>
                        )}
                    </div>
                )}

                {activeTab === 'opening-reveal' && (
                    <div className="dashboard-panel opening-reveal-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Opening Reveal</p>
                                <h2>Edit the invite intro</h2>
                            </div>

                        </div>
                        <p className="dashboard-note">
                            Opening Reveal controls the first animation and the optional image guests can see before the invitation content.
                        </p>

                        <div className="opening-reveal-layout">
                            <div className="opening-reveal-editor-groups">
                                <section className="opening-reveal-group">
                                    <div className="opening-reveal-group-header">
                                        <span>Reveal Animation</span>
                                        <p>Choose the opening sequence, poster, tap text, and music.</p>
                                    </div>
                                    <div className="opening-reveal-option-grid">
                                        {revealAnimationOptions.map((option) => (
                                            <OpeningRevealOptionCard
                                                key={option.key}
                                                label={option.label}
                                                helper={option.helper}
                                                meta={option.themeLabel}
                                                imageSrc={option.posterSrc}
                                                selected={weddingData.hero.revealStyle === option.revealStyle && weddingData.hero.videoSrc === option.videoSrc}
                                                disabled={option.disabled}
                                                onClick={() => applyRevealAnimation(option)}
                                            />
                                        ))}
                                    </div>
                                    <div className="form-grid opening-reveal-fields">
                                        <TextField label="Tap to Reveal Text" value={weddingData.hero.revealCtaText} multiline rows={2} onChange={(value) => updateHero('revealCtaText', value)} />
                                        <SelectField
                                            label="Music / Audio"
                                            value={resolveAssetPath(weddingData.music.audioSrc)}
                                            options={musicOptions.map((option) => option.value)}
                                            optionLabels={musicOptionLabels}
                                            onChange={applyMusic}
                                        />
                                        <ToggleField
                                            label="Reveal image after video"
                                            checked={weddingData.hero.skipRevealImage !== true}
                                            onLabel="Visible"
                                            offLabel="Skipped"
                                            helperText="When skipped, guests go from the opening video directly to Our Story/content."
                                            onChange={(checked) => updateHero('skipRevealImage', !checked)}
                                        />
                                    </div>
                                </section>

                                {weddingData.hero.skipRevealImage !== true && (
                                    <section className="opening-reveal-group">
                                        <div className="opening-reveal-group-header">
                                            <span>Revealed Image</span>
                                            <p>This image appears after the opening animation completes.</p>
                                        </div>
                                        <div className="opening-reveal-option-grid">
                                            {revealedImageOptions.map((option) => (
                                                <OpeningRevealOptionCard
                                                    key={option.key}
                                                    label={option.label}
                                                    helper={option.helper}
                                                    meta={option.themeLabel}
                                                    imageSrc={option.thumbnailSrc}
                                                    selected={weddingData.hero.revealImageSrc === option.imageSrc}
                                                    onClick={() => applyRevealedImage(option)}
                                                />
                                            ))}
                                        </div>
                                        <WeddingMediaLibrary
                                            assets={weddingMedia}
                                            pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                            selectedSrc={weddingData.hero.revealImageSrc}
                                            isUploading={mediaUploadingSection === 'opening-reveal'}
                                            isLoading={isWeddingMediaLoading}
                                            setupRequired={weddingMediaSetupRequired}
                                            disabled={!supabaseWeddingId}
                                            onUpload={(file) => void uploadWeddingImage(file, 'opening-reveal', (imageSrc) => updateHero('revealImageSrc', imageSrc))}
                                            onSelect={(asset) => updateHero('revealImageSrc', asset.publicUrl)}
                                            onDelete={(asset) => void removeWeddingMediaAsset(asset)}
                                            isInUse={isWeddingMediaInUse}
                                        />
                                    </section>
                                )}
                            </div>

                            <OpeningRevealPreview
                                key={JSON.stringify([
                                    weddingData.hero.videoSrc, weddingData.hero.posterSrc, weddingData.hero.revealImageSrc,
                                    weddingData.hero.revealCtaText, weddingData.hero.skipRevealImage,
                                    weddingData.couple.backgroundImageSrc, weddingData.music.audioSrc,
                                ])}
                                hero={weddingData.hero}
                                couple={weddingData.couple}
                                musicTitle={weddingData.music.title}
                                musicSrc={weddingData.music.audioSrc}
                            />
                        </div>
                    </div>
                )}

                {activeTab === 'our-story' && (
                    <div className="dashboard-panel our-story-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Our Story</p>
                                <h2>Edit the couple story</h2>
                            </div>

                        </div>
                        <p className="dashboard-note">
                            Our Story uses one shared data model across all templates.
                        </p>

                        <div className="our-story-layout">
                            <div className="our-story-editor-groups">
                                <section className="our-story-group">
                                    <ToggleField
                                        label="Our Story section"
                                        checked={weddingData.couple.enabled}
                                        onLabel="Visible"
                                        offLabel="Hidden"
                                        onChange={(checked) => updateCouple('enabled', checked)}
                                    />
                                    <div className="form-grid">
                                        <TextField label="Couple Display Name" value={weddingData.couple.displayName} multiline rows={2} onChange={(value) => updateCouple('displayName', value)} />
                                        <TextField label="Subtitle" value={weddingData.couple.introLine} multiline rows={2} onChange={(value) => updateCouple('introLine', value)} />
                                        <TextField label="Story Title" value={weddingData.couple.storyTitle} multiline rows={2} onChange={(value) => updateCouple('storyTitle', value)} />
                                    </div>
                                    <label className="dashboard-field">
                                        <span>Story Text</span>
                                        <textarea
                                            value={weddingData.couple.storyText}
                                            onChange={(event) => updateCouple('storyText', event.target.value)}
                                            rows={5}
                                        />
                                        <small>Paste website URLs to make them clickable on the invitation.</small>
                                    </label>
                                </section>

                                <section className="our-story-group appearance-settings-group">
                                    <div className="opening-reveal-group-header"><span>Appearance</span></div>
                                    <TypographyAppearance value={weddingData.couple.typography ?? {}} onChange={value => updateCouple('typography', normalizeSectionTypography(value))} />
                                </section>
                                <section className="our-story-group">
                                    <div className="opening-reveal-group-header">
                                        <span>Story Image</span>
                                        <p>Choose the visual that appears in your story section.</p>
                                    </div>
                                    <div className="our-story-image-grid">
                                        {visibleStoryImageOptions.map((option) => (
                                            <button
                                                key={option.key}
                                                className={`story-image-card ${resolveAssetPath(weddingData.couple.backgroundImageSrc) === option.imageSrc ? 'selected' : ''}`}
                                                type="button"
                                                onClick={() => applyStoryImage(option)}
                                            >
                                                <img src={resolveAssetPath(option.thumbnailSrc)} alt="" loading="lazy" decoding="async" />
                                                <strong>{option.label}</strong>
                                                <span>{option.themeLabel}</span>
                                            </button>
                                        ))}
                                    </div>
                                    <WeddingMediaLibrary
                                        assets={weddingMedia}
                                        pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                        selectedSrc={weddingData.couple.backgroundImageSrc}
                                        isUploading={mediaUploadingSection === 'our-story'}
                                        isLoading={isWeddingMediaLoading}
                                        setupRequired={weddingMediaSetupRequired}
                                        disabled={!supabaseWeddingId}
                                        onUpload={(file) => void uploadWeddingImage(file, 'our-story', (imageSrc) => updateCouple('backgroundImageSrc', imageSrc))}
                                        onSelect={(asset) => updateCouple('backgroundImageSrc', asset.publicUrl)}
                                        onDelete={(asset) => void removeWeddingMediaAsset(asset)}
                                        isInUse={isWeddingMediaInUse}
                                    />
                                </section>
                            </div>

                            <OurStoryPreview couple={weddingData.couple} />
                        </div>
                    </div>
                )}

                {activeTab === 'couple' && (
                    <div className="dashboard-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Couple</p>
                                <h2>Edit couple details</h2>
                            </div>

                        </div>
                        <ToggleField
                            label="Couple section"
                            checked={weddingData.couple.enabled}
                            onLabel="Visible"
                            offLabel="Hidden"
                            onChange={(checked) => updateCouple('enabled', checked)}
                        />
                        <div className="form-grid">
                            <TextField label="Bride name" value={weddingData.couple.brideName} error={validation.brideName} onChange={(value) => updateCouple('brideName', value)} />
                            <TextField label="Groom name" value={weddingData.couple.groomName} error={validation.groomName} onChange={(value) => updateCouple('groomName', value)} />
                            <TextField label="Display name" value={weddingData.couple.displayName} multiline rows={2} onChange={(value) => updateCouple('displayName', value)} />
                            <TextField label="Intro line" value={weddingData.couple.introLine} multiline rows={2} onChange={(value) => updateCouple('introLine', value)} />
                            <TextField label="Blessing line" value={weddingData.couple.blessingLine} multiline rows={2} onChange={(value) => updateCouple('blessingLine', value)} />
                        </div>
                    </div>
                )}

                {activeTab === 'events' && (
                    <div className="dashboard-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Events</p>
                                <h2>Wedding events</h2>
                            </div>
                            <div className="dashboard-header-actions">

                                <button className="dashboard-primary-btn" type="button" onClick={addEvent}>Add event</button>
                            </div>
                        </div>
                        <div className="event-editor-list">
                            {weddingData.events.map((event, index) => (
                                <div className="event-editor" key={event.id}>
                                    <div className="event-editor-header">
                                        <h3>{event.eventName || `Event ${index + 1}`}</h3>
                                        <div className="event-order-actions">
                                            <button type="button" onClick={() => moveEvent(index, -1)} disabled={index === 0}>Move Up</button>
                                            <button type="button" onClick={() => moveEvent(index, 1)} disabled={index === weddingData.events.length - 1}>Move Down</button>
                                            <button type="button" onClick={() => deleteEvent(index)}>Delete</button>
                                        </div>
                                    </div>
                                    <div className="event-editor-body">
                                        <div className="event-editor-main">
                                            <section className="event-settings-group">
                                                <div className="event-settings-group-header">
                                                    <span>Basic Details</span>
                                                    <p>Name the function and choose the event category.</p>
                                                </div>
                                                <div className="event-editor-fields form-grid">
                                                    <TextField label="Event name" value={event.eventName} error={validation.events[index]?.eventName} multiline rows={2} onChange={(value) => updateEvent(index, 'eventName', value)} />
                                                    <SelectField
                                                        label="Event type"
                                                        value={event.eventKey ?? ''}
                                                        options={eventTypeOptions}
                                                        optionLabels={eventTypeLabels}
                                                        onChange={(value) => updateEvent(index, 'eventKey', value)}
                                                    />
                                                    <TextField label="Date" value={event.date} error={validation.events[index]?.date} onChange={(value) => updateEvent(index, 'date', value)} />
                                                    <TextField label="Start time" value={event.startTime} error={validation.events[index]?.startTime} onChange={(value) => updateEvent(index, 'startTime', value)} />
                                                    <SelectField label="Event time zone"
                                                        value={event.eventTimeZone ?? ''}
                                                        options={eventTimeZoneOptions}
                                                        optionLabels={{ '': getEventTimeZone(event) ? 'Automatic (' + getEventTimeZone(event) + ')' : 'Choose the venue time zone' }}
                                                        onChange={(value) => updateEvent(index, 'eventTimeZone', value)} />
                                                    {event.eventShowCalendar !== false && !getEventCalendarUrl(event) && (
                                                        <p className="dashboard-note" role="status">Add a valid date, start time and venue time zone to enable Add to Calendar. Example: 31 January 2027, 7:00 PM.</p>
                                                    )}
                                                </div>
                                            </section>

                                            <section className="event-settings-group">
                                                <div className="event-settings-group-header">
                                                    <span>Location</span>
                                                    <p>Add venue details and an optional Google Maps link.</p>
                                                </div>
                                                <div className="event-editor-fields form-grid">
                                                    <TextField label="Venue name" value={event.venueName} error={validation.events[index]?.venueName} multiline rows={2} onChange={(value) => updateEvent(index, 'venueName', value)} />
                                                    <TextField label="City" value={event.city} multiline rows={2} onChange={(value) => updateEvent(index, 'city', value)} />
                                                    <TextField label="Google Maps link (optional)" value={event.mapsUrl} onChange={(value) => updateEvent(index, 'mapsUrl', value)} />
                                                </div>
                                            </section>

                                            <section className="event-settings-group appearance-settings-group event-appearance-group">
                                                <div className="event-settings-group-header"><span>Appearance</span></div>
                                                <div className="event-appearance-layout">
                                                    <h4>Layout and effects</h4>
                                                    <div className="event-appearance-fields">
                                                        <SelectField
                                                            label="Text position"
                                                            value={normalizeEventTextPositionOption(event.eventTextPosition)}
                                                            options={eventTextPositionOptions}
                                                            optionLabels={eventTextPositionLabels}
                                                            onChange={(value) => updateEvent(index, 'eventTextPosition', value as NonNullable<WeddingEvent['eventTextPosition']>)}
                                                        />
                                                        <SelectField
                                                            label="Text contrast"
                                                            value={event.eventTextStyle ?? 'auto'}
                                                            options={eventTextStyleOptions}
                                                            optionLabels={eventTextStyleLabels}
                                                            onChange={(value) => updateEvent(index, 'eventTextStyle', value as WeddingEvent['eventTextStyle'])}
                                                        />
                                                        <SelectField
                                                            label="Animation"
                                                            value={normalizeEventAnimationKey(event.eventAnimationKey)}
                                                            options={eventAnimationKeys}
                                                            optionLabels={eventAnimationOptionLabels}
                                                            onChange={(value) => updateEvent(index, 'eventAnimationKey', value as WeddingEvent['eventAnimationKey'])}
                                                        />
                                                    </div>
                                                    <p>Contrast adjusts text shadows and default colors. Custom text colors take priority.</p>
                                                </div>
                                                <TypographyAppearance
                                                    value={event.typography ?? {}}
                                                    onChange={value => updateEvent(index, 'typography', normalizeSectionTypography(value))}
                                                    defaultColor={(event.eventTextStyle === 'light' || (event.eventTextStyle !== 'dark' && getEventVisualByKey(event.eventVisualKey)?.defaultTextStyle === 'light')) ? '#FFFFFF' : '#1A1A1A'}
                                                />
                                            </section>
                                            <section className="event-settings-group">
                                                <div className="event-settings-group-header"><span>Guest options</span></div>
                                                <div className="event-toggle-grid">
                                                    <ToggleField
                                                        label="Add to Calendar button"
                                                        checked={event.eventShowCalendar !== false}
                                                        onLabel="Visible"
                                                        offLabel="Hidden"
                                                        onChange={(checked) => updateEvent(index, 'eventShowCalendar', checked)}
                                                    />
                                                    <ToggleField
                                                        label="Invitee count"
                                                        checked={event.eventShowInvitedCount === true}
                                                        onLabel="Visible"
                                                        offLabel="Hidden"
                                                        helperText="Shows each guest/family their invited count for this event."
                                                        onChange={(checked) => updateEvent(index, 'eventShowInvitedCount', checked)}
                                                    />
                                                </div>
                                            </section>
                                        </div>

                                        <EventVisualPicker
                                            key={weddingData.wedding.themeKey}
                                            event={event}
                                            themeKey={weddingData.wedding.themeKey}
                                            onSelect={(visualKey) => updateEvent(index, 'eventVisualKey', visualKey)}
                                            isAdminMode={isAdminMode}
                                            persistenceKey={eventVisualPickerStorageKey}
                                            uploadedMedia={weddingMedia}
                                            pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                            isMediaUploading={mediaUploadingSection === 'events'}
                                            isMediaLoading={isWeddingMediaLoading}
                                            mediaSetupRequired={weddingMediaSetupRequired}
                                            mediaUploadDisabled={!supabaseWeddingId}
                                            onUploadMedia={(file) => void uploadWeddingImage(file, 'events', (imageSrc) => updateEvent(index, 'eventVisualKey', imageSrc))}
                                            onDeleteMedia={(asset) => void removeWeddingMediaAsset(asset)}
                                            isMediaInUse={isWeddingMediaInUse}
                                        />
                                    </div>
                                </div>
                            ))}
                            {weddingData.events.length === 0 && (
                                <p className="dashboard-note">No events yet. Add your first event.</p>
                            )}
                        </div>
                    </div>
                )}

                {activeTab === 'guests' && (hasDashboardGuestAccess ? (
                    <div className="dashboard-panel guest-list-panel invitation-management-panel">
                        {guestBeingEdited && <GuestDetailsEditor guest={guestBeingEdited} onClose={() => setEditingGuestField(null)} onSave={saveGuestDetails} />}
                        <div className="dashboard-panel-header invitation-management-header">
                            <div>
                                <h2>Guests &amp; Invitations</h2>
                                {invitationManagementView === "individual" && <p>{guestSummary.totalGuests.toLocaleString()} guest entries · {guestSummary.totalPeople.toLocaleString()} people</p>}
                            </div>
                            {invitationManagementView === "individual" && (
                                <div className="guest-header-actions">
                                    {dashboardWhatsApp.state?.sendingEnabled === true && (
                                        <button type="button" className="dashboard-primary-btn secondary"
                                            disabled={dashboardWhatsApp.loading || isGuestMessageHistoryLoading}
                                            onClick={() => {
                                                dashboardWhatsApp.refresh();
                                                setGuestMessageHistoryVersion((version) => version + 1);
                                            }}>
                                            <RefreshCw size={15} aria-hidden="true" />
                                            {dashboardWhatsApp.loading || isGuestMessageHistoryLoading ? "Refreshing sharing history…" : "Refresh sharing history"}
                                        </button>
                                    )}
                                    <button type="button" className="dashboard-primary-btn secondary" disabled={isRsvpLoading} onClick={() => setRsvpLoadAttempt((attempt) => attempt + 1)}>Refresh guests</button>
                                    <button type="button" className="dashboard-primary-btn secondary guest-export-button" onClick={exportGuestsCsv}>Export CSV</button>
                                    <div className="guest-add-actions" role="group" aria-label="Add guests">
                                        <button type="button" className="dashboard-primary-btn secondary guest-import-toggle"
                                            aria-expanded={isGuestImportOpen} aria-controls="guest-csv-import"
                                            onClick={() => setIsGuestImportOpen((open) => !open)}>
                                            Add guest via CSV
                                        </button>
                                        <button type="button" className="dashboard-primary-btn" disabled={cannotAddGuest} onClick={addGuest}>
                                            <Plus size={17} aria-hidden="true" /> Add guest manually
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="invitation-management-navigation">
                            <div className="invitation-management-tabs" role="tablist" aria-label="Invitation types">
                                {invitationViews.map(({ id, title }, index) => (
                                    <button
                                        type="button"
                                        role="tab"
                                        key={id}
                                        id={'invitations-tab-' + id}
                                        aria-controls="invitations-view"
                                        aria-selected={invitationManagementView === id}
                                        tabIndex={invitationManagementView === id ? 0 : -1}
                                        className={invitationManagementView === id ? 'active' : ''}
                                        onClick={() => selectInvitationManagementView(id)}
                                        onKeyDown={(event) => {
                                            const last = invitationViews.length - 1;
                                            const keyIndex = { ArrowLeft: (index + last) % (last + 1), ArrowRight: (index + 1) % (last + 1), Home: 0, End: last };
                                            const target = keyIndex[event.key as keyof typeof keyIndex];
                                            if (target === undefined) return;
                                            event.preventDefault();
                                            const nextView = invitationViews[target].id;
                                            selectInvitationManagementView(nextView);
                                            document.getElementById('invitations-tab-' + nextView)?.focus();
                                        }}
                                    >
                                        {title}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div role="tabpanel" id="invitations-view" aria-labelledby={'invitations-tab-' + invitationManagementView}>
                        {invitationManagementView === 'individual' ? (
                            <>
                        <section id="guest-csv-import" className="guest-csv-panel" aria-labelledby="guest-csv-import-heading" hidden={!isGuestImportOpen}>
                            <h3 id="guest-csv-import-heading">Import your guest list</h3>
                            <div className="guest-csv-steps">
                                <div className="guest-csv-step">
                                    <h4>1. Fill in the template</h4>
                                    <p>Enter a name, mobile number, and family size for each guest entry. Include the + country code for international numbers (for example, +971501234567). Ten-digit Indian numbers can omit +91. Under each event, enter <strong>All</strong> for the whole group, a number for part of the group, or <strong>0</strong> when they’re not invited.</p>
                                    <button className="dashboard-primary-btn secondary" type="button" onClick={downloadGuestCsvTemplate}>Download CSV template</button>
                                </div>
                                <div className="guest-csv-step">
                                    <h4>2. Upload your file</h4>
                                    <p>Save the completed template as a CSV file, up to 5 MB. We’ll check it before you import.</p>
                                    <label className="csv-file-control">
                                        <input aria-label="Choose CSV file" type="file" accept=".csv,text/csv" disabled={isGuestCsvAnalyzing || isGuestCsvImporting} onChange={handleGuestCsvImport} />
                                    </label>
                                    {selectedGuestCsvFile && <span className="csv-selected-file">{selectedGuestCsvFile.name}</span>}
                                </div>
                            </div>
                            <details className="guest-csv-options">
                                <summary>Import options{guestImportMode === 'replace' ? ' · Replace the list' : ' · Add new guests'}</summary>
                                <label className="csv-mode-select">
                                    <span>How to import</span>
                                    <select value={guestImportMode} onChange={(event) => handleGuestImportModeChange(event.target.value as CsvImportMode)}
                                        disabled={isGuestCsvAnalyzing || isGuestCsvImporting}>
                                        <option value="append">Add new guests</option>
                                        <option value="replace">Replace the guest list</option>
                                    </select>
                                </label>
                                <p>Replacing the list removes guests missing from the file, along with their RSVPs.</p>
                            </details>
                            {isGuestCsvAnalyzing && <p className="csv-analysis-loading" role="status">Checking your CSV…</p>}
                            {guestCsvAnalysis && !isGuestCsvAnalyzing && (
                                <GuestCsvValidationPanel analysis={guestCsvAnalysis} mode={guestImportMode}
                                    currentGuestCount={weddingData.rsvp.guests.length} onDownloadIssues={downloadGuestCsvIssues} />
                            )}
                            {selectedGuestCsvFile && <div className="guest-csv-import-row">
                                <button className="dashboard-primary-btn secondary" type="button"
                                    disabled={!selectedGuestCsvFile || !guestCsvAnalysis || guestCsvAnalysis.issues.some((issue) => issue.level === 'error') || isGuestCsvAnalyzing || isGuestCsvImporting}
                                    onClick={() => {
                                        if (selectedGuestCsvFile) void importGuestCsvFile(selectedGuestCsvFile);
                                    }}>
                                    {isGuestCsvImporting ? 'Importing…' : guestImportMode === 'replace' ? 'Replace guest list' : 'Import guests'}
                                </button>
                            </div>}
                            {guestCsvImportMessage && <div className="csv-import-success" role="status">{guestCsvImportMessage}</div>}
                        </section>
                        {selectedGuestIds.length > 0 && (
                            <section className="guest-bulk-toolbar" aria-label="Selected guests">
                                <strong aria-live="polite">{selectedGuestIds.length} selected</strong>
                                <div>
                                    <button type="button" className="dashboard-primary-btn secondary" onClick={() => setSelectedGuestIds([])}>Clear selection</button>
                                    <button type="button" className="dashboard-primary-btn secondary guest-delete-selection" disabled={isDeletingGuests || isSavingDashboard || isGuestCsvImporting} onClick={deleteSelectedGuests}>Delete selected</button>
                                </div>
                            </section>
                        )}
                        {sharingIssue && <p className="dashboard-note" role="status">{sharingIssue}</p>}
                        {guestMessageHistoryError && (
                            <p className="dashboard-note" role="alert">{guestMessageHistoryError}</p>
                        )}
                        {rsvpLoadFailed && !isRsvpLoading && (
                            <div className="rsvp-load-error">
                                <p role="alert">Could not load RSVP responses.</p>
                                <button className="dashboard-primary-btn secondary" type="button" onClick={() => setRsvpLoadAttempt((attempt) => attempt + 1)}>Retry</button>
                            </div>
                        )}
                        {cannotAddGuest && <p className="guest-capacity-note limit-reached">This wedding has reached its guest capacity.</p>}
                        {guestImportWarnings.length > 0 && (
                            <div className="csv-warning-box csv-import-failure" role="alert">
                                <strong>Import could not be completed</strong>
                                <ul>
                                    {guestImportWarnings.map((warning) => (
                                        <li key={warning}>{warning}</li>
                                    ))}
                                </ul>
                                <p>The selected file and validation results have been kept so you can correct the issue and retry.</p>
                            </div>
                        )}
                        <div className="guest-filter-bar">
                            <div className="guest-filter-grid workspace-guest-filter-grid" role="group" aria-label="Guest filters">
                                <label className="guest-filter-field guest-filter-search">
                                    <span>Search</span>
                                    <input
                                        value={guestSearchQuery}
                                        onChange={(event) => {
                                            setGuestSearchQuery(event.target.value);
                                            setGuestPage(1);
                                        }}
                                        placeholder="Name or phone"
                                    />
                                </label>
                                <label className="guest-filter-field">
                                    <span>Category</span>
                                    <select
                                        value={guestCategoryFilter}
                                        onChange={(event) => {
                                            setGuestCategoryFilter(event.target.value);
                                            setGuestPage(1);
                                        }}
                                    >
                                        <option value="all">All categories</option>
                                        {weddingData.rsvp.guests.some((guest) => !guest.category.trim()) && (
                                            <option value="uncategorized">Uncategorized</option>
                                        )}
                                        {guestCategoryOptions.map((category) => (
                                            <option key={category} value={category}>{category}</option>
                                        ))}
                                    </select>
                                </label>
                                <label className="guest-filter-field">
                                    <span>Send status</span>
                                    <select
                                        value={guestWhatsAppFilter}
                                        onChange={(event) => {
                                            setGuestWhatsAppFilter(event.target.value as GuestWhatsAppFilter);
                                            setGuestPage(1);
                                        }}
                                    >
                                        <option value="all">Any status</option>
                                        <option value="invite-not-sent">Invite not sent</option>
                                        <option value="invite-sent">Invite sent</option>
                                        <option value="needs-reminder">Invited, awaiting RSVP</option>
                                        <option value="no-reminders">Invited, no reminders</option>
                                        <option value="reminders-sent">At least one reminder</option>
                                        <option value="multiple-reminders">Multiple reminders</option>
                                        <optgroup label="WhatsApp delivery history">
                                            <option value="delivered">Delivered</option>
                                            <option value="read">Read</option>
                                            <option value="failed">Delivery failed</option>
                                        </optgroup>
                                    </select>
                                </label>
                                <label className="guest-filter-field">
                                    <span>RSVP progress</span>
                                    <select
                                        value={guestRsvpFilter}
                                        onChange={(event) => {
                                            setGuestRsvpFilter(event.target.value as GuestRsvpFilter);
                                            setPendingRsvpEventId('');
                                            setGuestPage(1);
                                        }}
                                    >
                                        <option value="all">Any progress</option>
                                        <option value="no-response">No response yet</option>
                                        <option value="pending">Awaiting reply</option>
                                        <option value="complete">All events answered</option>
                                        <option value="attending">Attending an event</option>
                                        <option value="maybe">Maybe for an event</option>
                                        <option value="declined">Declined all events</option>
                                    </select>
                                </label>
                                <label className="guest-filter-field">
                                    <span>Last RSVP update</span>
                                    <select
                                        value={guestActivityFilter}
                                        onChange={(event) => {
                                            setGuestActivityFilter(event.target.value as GuestActivityFilter);
                                            setGuestPage(1);
                                        }}
                                    >
                                        <option value="all">Any time</option>
                                        <option value="never">Never submitted</option>
                                        <option value="last-7-days">Updated in last 7 days</option>
                                        <option value="older-than-7-days">Updated over 7 days ago</option>
                                    </select>
                                </label>
                                <label className="guest-filter-field">
                                    <span>Readiness</span>
                                    <select
                                        value={guestReadinessFilter}
                                        onChange={(event) => {
                                            setGuestReadinessFilter(event.target.value as GuestReadinessFilter);
                                            setGuestPage(1);
                                        }}
                                    >
                                        <option value="all">All guests</option>
                                        <option value="ready">Ready to invite</option>
                                        <option value="needs-attention">Needs attention</option>
                                        <option value="save-issue">Unsaved or save failed</option>
                                    </select>
                                </label>
                            </div>
                            {pendingRsvpEvent && (
                                <div className="guest-filter-header">
                                    <strong>Waiting for a reply to {pendingRsvpEvent.eventName}</strong>
                                    <button className="guest-filter-clear" type="button" onClick={() => { setPendingRsvpEventId(''); setGuestPage(1); }}>Any event</button>
                                </div>
                            )}
                            {activeGuestFilterCount > 0 && (
                                <div className="guest-filter-header">
                                    <div>
                                        <span>
                                            {filteredGuestRows.length.toLocaleString()} of {weddingData.rsvp.guests.length.toLocaleString()} guests
                                        </span>
                                    </div>
                                    <button className="guest-filter-clear" type="button" onClick={clearGuestFilters}>
                                        Clear filters ({activeGuestFilterCount})
                                    </button>
                                </div>
                            )}
                        </div>
                        <div className="guest-mobile-list" aria-label="Guest list">
                            {paginatedGuestRows.map(({ guest, guestIndex }) => {
                                const isExpanded = expandedGuestId === guest.id;

                                const guestDraftStatus = getGuestDraftStatus(guest);

                                return (
                                    <article className="guest-mobile-card" key={guest.id}>
                                        <div className="guest-mobile-card-header">
                                            <input
                                                aria-label={`Select ${guest.guestName || 'guest'}`}
                                                className="guest-select-checkbox"
                                                type="checkbox"
                                                checked={selectedGuestIds.includes(guest.id)}
                                                onChange={() => toggleGuestSelection(guest.id)}
                                            />
                                            <div className="guest-mobile-card-name">
                                                <strong>{guest.guestName || "Unnamed guest"}</strong>
                                                {guestDraftStatus.tone !== 'saved' && <span className={"guest-save-status " + guestDraftStatus.tone}>{guestDraftStatus.label}</span>}
                                                {guestDraftStatus.tone === "error" && <div className="guest-save-error"><em>{guestDraftStatus.title}</em><button type="button" onClick={() => void handleSaveGuest(guest.id)}>Retry save</button><button type="button" onClick={() => cancelGuestChanges(guest.id)}>Discard guest edits</button></div>}
                                            </div>
                                            <GuestRowEditButton label="Edit guest" ariaLabel={`Edit ${guest.guestName || 'guest'}`} onClick={() => setEditingGuestField({ guestId: guest.id })} />
                                        </div>
                                        <div className="guest-mobile-card-summary">
                                            <GuestContactDetails guest={guest} />
                                            <div className="guest-mobile-editable-row">
                                                <div className="guest-row-edit-heading">
                                                    <strong>Invited events</strong>
                                                    <GuestRowEditButton label={isExpanded ? 'Done' : 'Edit events'} ariaLabel={isExpanded ? 'Close invited events editor' : 'Edit invited events'}
                                                        expanded={isExpanded} onClick={() => setExpandedGuestId(isExpanded ? null : guest.id)} />
                                                </div>
                                                <div className="guest-event-name-list">
                                                    <span>
                                                        {weddingData.events
                                                            .filter((event) => guest.invitedEventIds.includes(event.id))
                                                            .map((event) => event.eventName + " · " + guestEventCountLabel(guest, event.id))
                                                            .join(", ") || "No events selected"}
                                                    </span>
                                                </div>
                                            </div>
                                            {isExpanded && (
                                                <div className="guest-mobile-editor guest-mobile-inline-event-editor">
                                                    <div className="guest-mobile-event-editor">
                                                        <strong>Choose invited events</strong>
                                                        <div className="guest-event-options compact">
                                                            {weddingData.events.map((event) => (
                                                                <label key={event.id} className="guest-event-count-option">
                                                                    <span className="guest-event-count-check">
                                                                        <input
                                                                            type="checkbox"
                                                                            checked={guest.invitedEventIds.includes(event.id)}
                                                                            onChange={() => toggleGuestEvent(guestIndex, event.id)}
                                                                        />
                                                                        {event.eventName}
                                                                    </span>
                                                                    {guest.invitedEventIds.includes(event.id) && (
                                                                        <span className="guest-event-scope-input">
                                                                            <span>Invitees</span>
                                                                            <select
                                                                                aria-label={`${event.eventName} invitee scope`}
                                                                                value={getGuestEventInviteScope(guest, event.id)}
                                                                                onChange={(inputEvent) => updateGuestEventInviteScope(guestIndex, event.id, inputEvent.target.value as InviteeCountDisplayMode)}
                                                                            >
                                                                                <option value="all">All family members</option>
                                                                                <option value="number">Specific number</option>
                                                                            </select>
                                                                            {getGuestEventInviteScope(guest, event.id) === 'number' && (
                                                                                <select
                                                                                    aria-label={`${event.eventName} invitee count`}
                                                                                    value={getGuestEventInvitedCount(guest, event.id)}
                                                                                    onChange={(inputEvent) => updateGuestEventInvitedCount(guestIndex, event.id, Number(inputEvent.target.value))}
                                                                                >
                                                                                    {Array.from({ length: normalizeInvitedCount(guest.invitedCount) }, (_, countIndex) => countIndex + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                                                                                </select>
                                                                            )}
                                                                        </span>
                                                                    )}
                                                                </label>
                                                            ))}
                                                        </div>
                                                        {validation.guests[guestIndex]?.invitedEventIds && <em>{validation.guests[guestIndex]?.invitedEventIds}</em>}
                                                    </div>
                                                </div>
                                            )}
                                            {renderGuestRsvpActivity(guest.id)}
                                        </div>
                                        <section className="guest-mobile-invitation">
                                            <h4>Invitation</h4>
                                            {renderGuestInvitationActions(guest)}
                                        </section>
                                    </article>
                                );
                            })}
                            {filteredGuestRows.length === 0 && (
                                <p className="dashboard-note">
                                    {weddingData.rsvp.guests.length === 0
                                        ? 'No guests yet. Add a guest manually or upload a CSV.'
                                        : 'No guests match the current filters.'}
                                </p>
                            )}
                        </div>
                        <div className="guest-table-wrap guest-roster-table-wrap">
                            <table className="guest-table">
                                <thead>
                                    <tr>
                                        <th scope="col">
                                            <div className="guest-column-heading">
                                                <input
                                                    aria-label="Select all guests on this page"
                                                    className="guest-select-checkbox"
                                                    type="checkbox"
                                                    checked={areAllVisibleGuestsSelected}
                                                    onChange={toggleAllVisibleGuests}
                                                />
                                                Guest Details
                                            </div>
                                        </th>
                                        <th scope="col">Invited Events</th>
                                        <th scope="col">RSVP &amp; Activity</th>
                                        <th scope="col">Invitation</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paginatedGuestRows.map(({ guest, guestIndex }) => {
                                        const guestDraftStatus = getGuestDraftStatus(guest);


                                        return (
                                            <Fragment key={guest.id}>
                                                {renderGuestInvitationActions(guest, (sharing, activity) => <>
                                                    <tr className="guest-roster-row">
                                                        <td className="guest-identity-cell">
                                                            <div className="guest-identity-heading guest-row-edit-heading">
                                                                <input aria-label={"Select " + (guest.guestName || "guest")} className="guest-select-checkbox" type="checkbox"
                                                                    checked={selectedGuestIds.includes(guest.id)} onChange={() => toggleGuestSelection(guest.id)} />
                                                                <strong>{guest.guestName || "Unnamed guest"}</strong>
                                                                <GuestRowEditButton label="Edit guest" ariaLabel={`Edit ${guest.guestName || 'guest'}`} onClick={() => setEditingGuestField({ guestId: guest.id })} />
                                                            </div>
                                                            <GuestContactDetails guest={guest} />
                                                            {guestDraftStatus.tone !== 'saved' && <span className={"guest-save-status " + guestDraftStatus.tone}>{guestDraftStatus.label}</span>}
                                                            {guestDraftStatus.tone === "error" && <div className="guest-save-error"><em>{guestDraftStatus.title}</em><button type="button" onClick={() => void handleSaveGuest(guest.id)}>Retry save</button><button type="button" onClick={() => cancelGuestChanges(guest.id)}>Discard guest edits</button></div>}
                                                            {guest.sourceOpenInvitationId && <span className="guest-source-status">Joined via group invitation</span>}
                                                        </td>
                                                        <td className="guest-events-cell">
                                                            <div className="guest-row-edit-heading">
                                                                <span className="guest-event-total">{guest.invitedEventIds.length === 0 ? 'No events' : `${guest.invitedEventIds.length} ${guest.invitedEventIds.length === 1 ? 'event' : 'events'}`}</span>
                                                                <GuestRowEditButton label={expandedGuestId === guest.id ? 'Done' : 'Edit events'}
                                                                    ariaLabel={expandedGuestId === guest.id ? 'Close invited events editor' : 'Edit invited events'} expanded={expandedGuestId === guest.id}
                                                                    onClick={() => setExpandedGuestId(expandedGuestId === guest.id ? null : guest.id)} />
                                                            </div>
                                                            <div className="guest-event-name-list">
                                                                {weddingData.events
                                                                    .filter((event) => guest.invitedEventIds.includes(event.id))
                                                                    .map((event) => <span key={event.id}>{event.eventName}<small>{guestEventCountLabel(guest, event.id)}</small></span>)}
                                                            </div>
                                                            {validation.guests[guestIndex]?.invitedEventIds && <em>{validation.guests[guestIndex]?.invitedEventIds}</em>}
                                                        </td>
                                                        <td className="guest-rsvp-activity-cell">
                                                            {renderGuestRsvpActivity(guest.id)}
                                                        </td>
                                                        <td className="guest-invitation-actions-cell">
                                                            {sharing}
                                                        </td>
                                                    </tr>
                                                    <tr className="guest-roster-activity-row">
                                                        <td colSpan={4}>
                                                            <section aria-label={`Send activity for ${guest.guestName || 'guest'}`}>{activity}</section>
                                                        </td>
                                                    </tr>
                                                </>)}
                                                {expandedGuestId === guest.id && (
                                                    <tr className="guest-events-row" key={`${guest.id}-events`}>
                                                        <td colSpan={4}>
                                                            <div className="guest-event-options compact">
                                                                {weddingData.events.map((event) => (
                                                                    <label key={event.id} className="guest-event-count-option">
                                                                        <span className="guest-event-count-check">
                                                                            <input
                                                                                type="checkbox"
                                                                                checked={guest.invitedEventIds.includes(event.id)}
                                                                                onChange={() => toggleGuestEvent(guestIndex, event.id)}
                                                                            />
                                                                            {event.eventName}
                                                                        </span>
                                                                        {guest.invitedEventIds.includes(event.id) && (
                                                                            <span className="guest-event-scope-input">
                                                                                <span>Invitees</span>
                                                                                <select
                                                                                    aria-label={`${event.eventName} invitee scope`}
                                                                                    value={getGuestEventInviteScope(guest, event.id)}
                                                                                    onChange={(inputEvent) => updateGuestEventInviteScope(guestIndex, event.id, inputEvent.target.value as InviteeCountDisplayMode)}
                                                                                >
                                                                                    <option value="all">All family members</option>
                                                                                    <option value="number">Specific number</option>
                                                                                </select>
                                                                                {getGuestEventInviteScope(guest, event.id) === 'number' && (
                                                                                    <select
                                                                                        aria-label={`${event.eventName} invitee count`}
                                                                                        value={getGuestEventInvitedCount(guest, event.id)}
                                                                                        onChange={(inputEvent) => updateGuestEventInvitedCount(guestIndex, event.id, Number(inputEvent.target.value))}
                                                                                    >
                                                                                        {Array.from({ length: normalizeInvitedCount(guest.invitedCount) }, (_, countIndex) => countIndex + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                                                                                    </select>
                                                                                )}
                                                                            </span>
                                                                        )}
                                                                    </label>
                                                                ))}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                            {filteredGuestRows.length === 0 && (
                                <p className="dashboard-note">
                                    {weddingData.rsvp.guests.length === 0
                                        ? 'No guests yet. Add a guest manually or upload a CSV.'
                                        : 'No guests match the current filters.'}
                                </p>
                            )}
                        </div>
                        {filteredGuestRows.length > 0 && (
                            <div className="guest-pagination" aria-label="Guest list pagination">
                                <p>
                                    Showing {firstVisibleGuestNumber.toLocaleString()}-{lastVisibleGuestNumber.toLocaleString()} of {filteredGuestRows.length.toLocaleString()} guest entries
                                </p>
                                <label>
                                    <span>Rows per page</span>
                                    <select
                                        value={guestPageSize}
                                        onChange={(event) => {
                                            setGuestPageSize(Number(event.target.value) as (typeof guestPageSizeOptions)[number]);
                                            setGuestPage(1);
                                        }}
                                    >
                                        {guestPageSizeOptions.map((size) => <option key={size} value={size}>{size}</option>)}
                                    </select>
                                </label>
                                <div className="guest-pagination-actions">
                                    <button
                                        type="button"
                                        disabled={currentGuestPage <= 1}
                                        onClick={() => setGuestPage(Math.max(1, currentGuestPage - 1))}
                                    >
                                        Previous
                                    </button>
                                    <span>Page {currentGuestPage} of {totalGuestPages}</span>
                                    <button
                                        type="button"
                                        disabled={currentGuestPage >= totalGuestPages}
                                        onClick={() => setGuestPage(Math.min(totalGuestPages, currentGuestPage + 1))}
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>
                        )}
                            </>
                        ) : (
                            <OpenInvitationsPanel
                                weddingId={supabaseWeddingId}
                                weddingSlug={weddingData.wedding.slug}
                                sharingIssue={sharingIssue}
                                events={weddingData.events}
                                dataClient={authenticatedDataClient ?? undefined}
                            />
                        )}
                        </div>
                    </div>
                ) : (
                    <RsvpPlanLockedPanel title="Invitations are locked" whatsAppContext={paymentWhatsAppContext} onOnlineBilling={onlineBilling ? openWorkspaceBilling : undefined} />
                ))}

                {activeTab === 'rsvp-settings' && (hasDashboardRsvpAccess ? (
                    <div className="dashboard-panel rsvp-settings-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">RSVP Form</p>
                                <h2>RSVP form settings</h2>
                            </div>

                        </div>
                        <section className="rsvp-settings-card rsvp-settings-card-stacked">
                            <div className="rsvp-settings-card-header">
                                <div>
                                    <h3>Guest RSVP form</h3>
                                    <p>Control what guests see when they submit RSVP from their personalized invite.</p>
                                </div>
                                <div className="dashboard-check-stack">
                                    <ToggleField
                                        label="Attending count question"
                                        checked={weddingData.rsvp.attendingCountEnabled}
                                        onLabel="Enabled"
                                        offLabel="Disabled"
                                        helperText="When guests select Yes, ask how many invitees will attend. The number is capped by their event invitee limit."
                                        onChange={(checked) => updateRsvp('attendingCountEnabled', checked)}
                                    />
                                    <ToggleField
                                        label="Meal preference on individual invitations"
                                        checked={weddingData.rsvp.mealPreferenceEnabled}
                                        onLabel="Enabled"
                                        offLabel="Disabled"
                                        helperText="Controls personalized guest links. Group invitations have their own meal-preference setting."
                                        onChange={(checked) => updateRsvp('mealPreferenceEnabled', checked)}
                                    />
                                </div>
                            </div>
                            <SectionBackgroundPicker
                                label="RSVP Background"
                                value={weddingData.rsvp.backgroundImageSrc}
                                onChange={(imageSrc) => updateRsvp('backgroundImageSrc', imageSrc)}
                                uploadedMedia={weddingMedia}
                                pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                isMediaUploading={mediaUploadingSection === 'rsvp'}
                                isMediaLoading={isWeddingMediaLoading}
                                mediaSetupRequired={weddingMediaSetupRequired}
                                mediaUploadDisabled={!supabaseWeddingId}
                                onUploadMedia={(file) => void uploadWeddingImage(file, 'rsvp', (imageSrc) => updateRsvp('backgroundImageSrc', imageSrc))}
                                onDeleteMedia={(asset) => void removeWeddingMediaAsset(asset)}
                                isMediaInUse={isWeddingMediaInUse}
                            />
                        </section>
                    </div>
                ) : (
                    <RsvpPlanLockedPanel title="RSVP Form is locked" whatsAppContext={paymentWhatsAppContext} onOnlineBilling={onlineBilling ? openWorkspaceBilling : undefined} />
                ))}
                {activeTab === 'rsvp' && (hasDashboardRsvpAccess ? (
                    <div className="dashboard-panel rsvp-dashboard-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <h2>RSVP responses</h2>
                            <div className="dashboard-header-actions">
                                <button className="dashboard-primary-btn secondary" type="button" disabled={isRsvpLoading}
                                    onClick={() => setRsvpLoadAttempt((attempt) => attempt + 1)}>Refresh responses</button>
                                <button className="dashboard-primary-btn secondary" type="button" disabled={isRsvpLoading || rsvpLoadFailed} onClick={exportRsvpCsv}>
                                    Export RSVP CSV
                                </button>
                                {!supabaseWeddingId && (
                                    <button className="dashboard-primary-btn secondary" type="button" onClick={clearMockRsvpResponses}>
                                        Clear Fallback RSVP Responses
                                    </button>
                                )}
                            </div>
                        </div>
                        {isRsvpLoading ? (
                            <p className="dashboard-note" role="status">Loading RSVP responses…</p>
                        ) : rsvpLoadFailed ? (
                            <div className="rsvp-load-error">
                                <p role="alert">Could not load RSVP responses.</p>
                                <button className="dashboard-primary-btn secondary" type="button" onClick={() => setRsvpLoadAttempt((attempt) => attempt + 1)}>Retry</button>
                            </div>
                        ) : (
                            <>
                                <section className="rsvp-reply-progress" aria-labelledby="rsvp-progress-heading">
                                    <div className="rsvp-progress-header">
                                        <div>
                                            <h3 id="rsvp-progress-heading">Who has replied?</h3>
                                            <p>{guestEntriesWithEvents > 0
                                                ? `One reply can cover a person or family. ${guestEntriesWithEvents.toLocaleString()} guest ${guestEntriesWithEvents === 1 ? 'entry has' : 'entries have'} events to answer.`
                                                : 'No guest entries have invited events yet.'}</p>
                                        </div>
                                        <button type="button" className="dashboard-primary-btn secondary"
                                            onClick={() => showGuestsByRsvp(guestEntriesAwaitingReplies > 0 ? 'pending' : 'all')}>
                                            {guestEntriesAwaitingReplies > 0 ? 'Find guests to follow up' : 'View guest responses'}
                                        </button>
                                    </div>
                                    {guestEntriesWithEvents > 0 && (
                                        <>
                                            <dl className="rsvp-progress-counts">
                                                <div><dt>Replied to all events</dt><dd>{completeReplies.toLocaleString()}</dd></div>
                                                <div><dt>Replied to some events</dt><dd>{partialReplies.toLocaleString()}</dd></div>
                                                <div><dt>No reply yet</dt><dd>{noReply.toLocaleString()}</dd></div>
                                            </dl>
                                            <progress aria-label="Guest entries that replied to all invited events" value={completeReplies} max={guestEntriesWithEvents} />
                                        </>
                                    )}
                                </section>

                                <RsvpTable title="Attendance by event" helperText="These are seats, including family members. If 2 of 4 guests accept, 2 seats are confirmed and 2 count under Not attending. Select an awaiting-reply count to find those guests."
                                    firstColumn="Event" columns={['Invited', 'Confirmed', 'Maybe', 'Not attending', 'Awaiting reply']} highlightColumn={1}
                                    emptyText="No events to report yet."
                                    rows={rsvpAnalytics.eventSummaries.map(({ event, invitedPeople, counts: { people } }) => ({
                                        id: event.id, label: event.eventName, values: [invitedPeople, people.yes, people.maybe, people.no, people.pending],
                                        pendingAction: people.pending ? () => showGuestsByRsvp('pending', event.id) : undefined,
                                    }))} />

                                <RsvpTable title="Replies by event" helperText="Each guest entry counts once, whether it represents one person or a family. Yes, No and Maybe all count as replies."
                                    firstColumn="Event" columns={['Guest entries invited', 'Replied', 'Reply rate', 'Awaiting reply']} highlightColumn={1}
                                    pendingUnit="guest entries" emptyText="No events to report yet."
                                    rows={rsvpAnalytics.eventSummaries.map(({ event, invitedGuests, counts: { families } }) => {
                                        const replied = invitedGuests.length - families.pending;
                                        const replyRate = invitedGuests.length > 0
                                            ? (replied / invitedGuests.length).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 2 })
                                            : '—';
                                        return {
                                            id: event.id, label: event.eventName, values: [invitedGuests.length, replied, replyRate, families.pending],
                                            pendingAction: families.pending ? () => showGuestsByRsvp('pending', event.id) : undefined,
                                        };
                                    })} />

                                <RsvpTable title="Meal preferences" helperText="Meal counts use confirmed seats. Guests without a recorded preference appear under Other / unspecified."
                                    firstColumn="Event" columns={['Confirmed seats', 'Veg', 'Non-veg', 'Jain', 'Other / unspecified']} highlightColumn={0}
                                    emptyText="No events to report yet."
                                    rows={rsvpAnalytics.eventMealSummaries.map(({ event, mealCounts: { veg, nonVeg, jain, other } }) => ({
                                        id: event.id, label: event.eventName, values: [veg + nonVeg + jain + other, veg, nonVeg, jain, other],
                                    }))} />

                                <RsvpTable title="Category breakdown"
                                    helperText={categoryReportEvent ? `Seat counts for ${categoryReportEvent.eventName}.` : 'Seat counts are summed across events. A person invited to two events counts twice.'}
                                    firstColumn="Category" columns={['Invited', 'Confirmed', 'Maybe', 'Not attending', 'Awaiting reply']} highlightColumn={1}
                                    actions={weddingData.events.length > 0 && (
                                        <label className="rsvp-category-filter">
                                            <span>Event</span>
                                            <select value={categoryReportEvent?.id ?? ''} onChange={(event) => setCategoryReportEventId(event.target.value)}>
                                                <option value="">All events</option>
                                                {weddingData.events.map(({ id, eventName }) => <option key={id} value={id}>{eventName}</option>)}
                                            </select>
                                        </label>
                                    )}
                                    emptyText={categoryReportEvent ? 'No guest entries are assigned to this event yet.' : 'No guest categories to report yet.'}
                                    rows={rsvpAnalytics.categorySummaries.map(({ category, invitedCount, counts: { people } }) => ({
                                        id: category, label: category, values: [invitedCount, people.yes, people.maybe, people.no, people.pending],
                                    }))} />
                            </>
                        )}
                    </div>
                ) : (
                    <RsvpPlanLockedPanel title="RSVP Responses is locked" whatsAppContext={paymentWhatsAppContext} onOnlineBilling={onlineBilling ? openWorkspaceBilling : undefined} />
                ))}

                {activeTab === 'closing-gallery' && (
                    <div className="dashboard-panel closing-gallery-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Closing Gallery</p>
                                <h2>Edit the final thank-you section</h2>
                            </div>

                        </div>
                        <p className="dashboard-note">
                            Closing Gallery appears at the end of the invite. The thank-you section always uses the common invite design; couple photos are optional.
                        </p>

                        <div className="closing-gallery-layout">
                            <div className="closing-gallery-editor-groups">
                                <section className="closing-gallery-group">
                                    <ToggleField
                                        label="Couple photos"
                                        checked={weddingData.closing.includePhotos}
                                        onLabel="Included"
                                        offLabel="Hidden"
                                        onChange={(checked) => updateClosing('includePhotos', checked)}
                                    />
                                    <div className="form-grid">
                                        <TextField label="Closing Line" value={weddingData.closing.closingLine} multiline rows={2} onChange={(value) => updateClosing('closingLine', value)} />
                                        <TextField label="Couple Display Name" value={weddingData.closing.coupleDisplayName} multiline rows={2} onChange={(value) => updateClosing('coupleDisplayName', value)} />
                                    </div>
                                    <label className="dashboard-field">
                                        <span>Thank You Message</span>
                                        <textarea
                                            value={weddingData.closing.message}
                                            onChange={(event) => updateClosing('message', event.target.value)}
                                            rows={4}
                                        />
                                        <small>Paste website URLs to make them clickable on the invitation.</small>
                                    </label>
                                    <SectionBackgroundPicker
                                        label="With Love Background"
                                        value={weddingData.closing.backgroundImageSrc}
                                        onChange={(imageSrc) => updateClosing('backgroundImageSrc', imageSrc)}
                                        uploadedMedia={weddingMedia}
                                        pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                        isMediaUploading={mediaUploadingSection === 'closing-gallery'}
                                        isMediaLoading={isWeddingMediaLoading}
                                        mediaSetupRequired={weddingMediaSetupRequired}
                                        mediaUploadDisabled={!supabaseWeddingId}
                                        onUploadMedia={(file) => void uploadWeddingImage(file, 'closing-gallery', (imageSrc) => updateClosing('backgroundImageSrc', imageSrc))}
                                        onDeleteMedia={(asset) => void removeWeddingMediaAsset(asset)}
                                        isMediaInUse={isWeddingMediaInUse}
                                    />
                                </section>

                                <section className="closing-gallery-group appearance-settings-group">
                                    <div className="opening-reveal-group-header"><span>Appearance</span></div>
                                    <TypographyAppearance value={weddingData.closing.typography ?? {}} onChange={value => updateClosing('typography', normalizeSectionTypography(value))} />
                                </section>
                                {weddingData.closing.includePhotos && (
                                    <section className="closing-gallery-group">
                                        <div className="opening-reveal-group-header">
                                            <span>Gallery Images</span>
                                            <p>Add up to three photos. Choose a preset or upload an image from your computer.</p>
                                        </div>
                                        <div className="closing-selected-grid">
                                            {weddingData.closing.carouselImages.filter(Boolean).slice(0, closingGalleryMaxImages).map((imageSrc, imageIndex) => (
                                                <article className="closing-selected-card" key={`${imageSrc}-${imageIndex}`}>
                                                    <img src={resolveAssetPath(imageSrc)} alt="" loading="lazy" decoding="async" />
                                                    <div>
                                                        <strong>Photo {imageIndex + 1}</strong>
                                                        <span>{imageSrc.startsWith('/assets/') ? 'Preset image' : 'Uploaded image'}</span>
                                                    </div>
                                                    <div className="closing-selected-actions">
                                                        <button type="button" onClick={() => setClosingImagePickerTarget(imageIndex)}>Replace</button>
                                                        <button type="button" onClick={() => removeClosingGalleryImage(imageIndex)}>Remove</button>
                                                    </div>
                                                </article>
                                            ))}
                                            {weddingData.closing.carouselImages.filter(Boolean).length === 0 && (
                                                <p className="dashboard-note compact">No photos selected yet.</p>
                                            )}
                                        </div>
                                        {weddingData.closing.carouselImages.filter(Boolean).length < closingGalleryMaxImages && (
                                            <button className="dashboard-primary-btn secondary" type="button" onClick={() => setClosingImagePickerTarget('add')}>
                                                Add Photo
                                            </button>
                                        )}
                                        {closingImagePickerTarget !== null && (
                                            <div className="closing-picker-panel">
                                                <div className="closing-picker-header">
                                                    <div>
                                                        <strong>{closingImagePickerTarget === 'add' ? 'Add photo' : 'Replace photo'}</strong>
                                                        <span>Choose a preset or upload your own image.</span>
                                                    </div>
                                                    <button type="button" onClick={() => setClosingImagePickerTarget(null)}>Close</button>
                                                </div>
                                                <div className="closing-image-grid">
                                                    {closingImagePresets.map((option) => (
                                                        <button
                                                            key={option.key}
                                                            className="story-image-card"
                                                            type="button"
                                                            onClick={() => setClosingGalleryImage(closingImagePickerTarget, option.imageSrc)}
                                                        >
                                                            <img src={resolveAssetPath(option.thumbnailSrc)} alt="" loading="lazy" decoding="async" />
                                                            <strong>{option.label}</strong>
                                                            <span>{option.themeLabel}</span>
                                                        </button>
                                                    ))}
                                                </div>
                                                <WeddingMediaLibrary
                                                    assets={weddingMedia}
                                                    pendingRemovalIds={pendingWeddingMediaDeletionIds}
                                                    isUploading={isClosingImageUploading}
                                                    isLoading={isWeddingMediaLoading}
                                                    setupRequired={weddingMediaSetupRequired}
                                                    disabled={!supabaseWeddingId}
                                                    onUpload={(file) => void uploadClosingGalleryImage(file)}
                                                    onSelect={(asset) => setClosingGalleryImage(closingImagePickerTarget, asset.publicUrl)}
                                                    onDelete={(asset) => void removeWeddingMediaAsset(asset)}
                                                    isInUse={isWeddingMediaInUse}
                                                />
                                            </div>
                                        )}
                                    </section>
                                )}
                            </div>

                            <ClosingGalleryPreview closing={weddingData.closing} />
                        </div>
                    </div>
                )}

                {activeTab === 'preview' && (
                    <div className="dashboard-panel preview-panel">
                        <div className="dashboard-panel-header dashboard-panel-header-row">
                            <div>
                                <p className="dashboard-eyebrow">Preview</p>
                                <h2>Wedding website preview</h2>
                            </div>
                            <button className="dashboard-primary-btn secondary" type="button" onClick={refreshPreview} disabled={isPreviewRefreshing}>
                                {isPreviewRefreshing ? 'Refreshing...' : 'Refresh Preview'}
                            </button>
                        </div>
                        <p className="dashboard-note">This preview loads the complete guest experience with all events visible.</p>
                        {previewError && <p className="dashboard-error-message">{previewError}</p>}
                        <DashboardPreviewErrorBoundary
                            resetKey={previewKey}
                            onError={(error) => {
                                console.error('Preview render failed:', error);
                                setPreviewError('Could not load preview. Please refresh or try again.');
                            }}
                        >
                            <Suspense fallback={<p role="status">Loading device preview…</p>}>
                                <DashboardDevicePreview data={weddingData} guest={previewGuest} revision={previewRefreshNonce} />
                            </Suspense>
                        </DashboardPreviewErrorBoundary>
                    </div>
                )}
            </section>
        </main>
    );
}

function GuestDetailsEditor({ guest, onClose, onSave }: {
    guest: WeddingGuest;
    onClose: () => void;
    onSave: (guestId: string, fields: { guestName: string; phone: string; category: string; familySize: number }) => Promise<boolean>;
}) {
    const [draft, setDraft] = useState({ guestName: guest.guestName, category: guest.category, familySize: guest.invitedCount });
    const [initialPhone] = useState(() => getGuestPhoneInput(guest.phone));
    const [phone, setPhone] = useState(initialPhone);
    const [phoneError, setPhoneError] = useState('');
    const [saving, setSaving] = useState(false);
    const [attemptFailed, setAttemptFailed] = useState(false);
    return (
        <dialog className="dashboard-whatsapp-dialog guest-details-dialog" aria-label="Edit guest" onClose={onClose}
            onCancel={(event) => { if (saving) event.preventDefault(); }} ref={(node) => { if (node && !node.open) node.showModal(); }}>
            <form onSubmit={async (event) => {
                event.preventDefault();
                if (saving) return;
                setAttemptFailed(false);
                const changed = phone.input !== initialPhone.input || phone.country !== initialPhone.country;
                const validated = changed ? validateGuestPhone(phone.input, phone.country) : null;
                if (validated?.error) {
                    setPhoneError(validated.error);
                    return;
                }
                setPhoneError('');
                setSaving(true);
                try {
                    if (await onSave(guest.id, { ...draft, phone: validated?.canonicalPhone ?? guest.phone })) onClose();
                    else setAttemptFailed(true);
                } finally { setSaving(false); }
            }}>
                <h2>Edit guest</h2>
                <label>Guest or family name<input autoFocus required value={draft.guestName} onChange={(event) => setDraft({ ...draft, guestName: event.target.value })} /></label>
                <GuestPhoneField label="Phone" value={phone} onChange={value => { setPhone(value); setPhoneError(''); }} error={phoneError} disabled={saving} />
                <label>Category<input value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} /></label>
                <label>Family size<select value={draft.familySize} onChange={(event) => setDraft({ ...draft, familySize: Number(event.target.value) })}>
                    {Array.from({ length: MAX_GUEST_FAMILY_SIZE }, (_, index) => index + 1).map((size) => <option key={size}>{size}</option>)}
                </select></label>
                {attemptFailed && <p role="alert">Could not save. Check the guest details or the wedding guest limit.</p>}
                <div className="dashboard-whatsapp-dialog-actions">
                    <button type="button" className="dashboard-primary-btn secondary" disabled={saving} onClick={onClose}>Cancel</button>
                    <button type="submit" className="dashboard-primary-btn" disabled={saving}>{saving ? "Saving…" : "Save guest"}</button>
                </div>
            </form>
        </dialog>
    );
}

function OpeningRevealOptionCard({
    label,
    helper,
    meta,
    imageSrc,
    selected,
    disabled = false,
    onClick,
}: {
    label: string;
    helper: string;
    meta: string;
    imageSrc: string;
    selected: boolean;
    disabled?: boolean;
    onClick: () => void;
}) {
    return (
        <button
            className={`or-option-card ${selected ? 'selected' : ''}`}
            type="button"
            disabled={disabled}
            onClick={onClick}
        >
            {imageSrc ? (
                <img src={resolveAssetPath(imageSrc)} alt="" loading="lazy" decoding="async" />
            ) : (
                <span className="or-option-placeholder">Soon</span>
            )}
            <strong>{label}</strong>
            <span>{meta}</span>
            <p>{helper}</p>
        </button>
    );
}

function OpeningRevealPreview({
    hero,
    couple,
    musicTitle,
    musicSrc,
}: {
    hero: SampleWeddingData['hero'];
    couple: SampleWeddingData['couple'];
    musicTitle: string;
    musicSrc: string;
}) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const audioRef = useRef<HTMLAudioElement | null>(null);
    const animationFrameRef = useRef<number | null>(null);
    const [previewState, setPreviewState] = useState<'poster' | 'playing' | 'paused' | 'revealed'>('poster');
    const [previewCurrentTime, setPreviewCurrentTime] = useState(0);
    const [revealTriggeredAt, setRevealTriggeredAt] = useState<number | null>(null);
    const [revealImageOpacity, setRevealImageOpacity] = useState(0);
    const [previewAudioEnabled, setPreviewAudioEnabled] = useState(false);
    const hasVideo = Boolean(hero.videoSrc.trim());
    const hasPoster = Boolean(hero.posterSrc.trim());
    const resolvedMusicSrc = resolveAssetPath(musicSrc);
    const hasMusic = Boolean(resolvedMusicSrc.trim());
    const isScrollOpeningPreview = isScrollReveal(hero);
    const skipRevealImage = hero.skipRevealImage === true;
    const revealLayerVisible = !skipRevealImage;
    const revealedImageSrc = resolveAssetPath(hero.revealImageSrc || (isScrollOpeningPreview ? couple.backgroundImageSrc : ''));
    const revealedImageAlt = hero.revealImageAlt || couple.displayName || 'Revealed image';
    const hasRevealImage = Boolean(revealedImageSrc.trim());

    useEffect(() => {
        const audio = audioRef.current;
        const video = videoRef.current;
        return () => {
            audio?.pause();
            video?.pause();
        };
    }, []);

    useEffect(() => {
        if (previewState !== 'playing') {
            if (animationFrameRef.current) {
                window.cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
            return undefined;
        }

        const tick = () => {
            if (!videoRef.current) return;
            const currentTime = videoRef.current.currentTime;
            setPreviewCurrentTime(currentTime);

            const duration = videoRef.current.duration;
            const progress = skipRevealImage ? 0 : getOpeningRevealCrossfadeProgress(currentTime, duration);
            setRevealImageOpacity(progress);
            if (!skipRevealImage && progress > 0 && revealTriggeredAt === null) {
                setRevealTriggeredAt(currentTime);
            }

            animationFrameRef.current = window.requestAnimationFrame(tick);
        };

        animationFrameRef.current = window.requestAnimationFrame(tick);

        return () => {
            if (animationFrameRef.current) {
                window.cancelAnimationFrame(animationFrameRef.current);
                animationFrameRef.current = null;
            }
        };
    }, [previewState, revealTriggeredAt, skipRevealImage]);

    const playPreview = (restart = false) => {
        if (!hasVideo) {
            setPreviewState('revealed');
            return;
        }

        setPreviewState('playing');
        window.setTimeout(() => {
            if (!videoRef.current) return;
            if (restart) {
                videoRef.current.currentTime = 0;
                if (audioRef.current) audioRef.current.currentTime = 0;
            }
            videoRef.current.muted = true;
            videoRef.current.play().catch(() => {
                audioRef.current?.pause();
                setPreviewState('revealed');
            });
            if (previewAudioEnabled && audioRef.current) {
                audioRef.current.play().catch(() => setPreviewAudioEnabled(false));
            }
        }, 0);
    };

    const pausePreview = () => {
        if (videoRef.current && previewState === 'playing') {
            videoRef.current.pause();
            audioRef.current?.pause();
            setPreviewCurrentTime(videoRef.current.currentTime);
            setPreviewState('paused');
        }
    };

    const replayPreview = () => {
        if (videoRef.current) {
            videoRef.current.pause();
            videoRef.current.currentTime = 0;
        }
        if (audioRef.current) {
            audioRef.current.pause();
            audioRef.current.currentTime = 0;
        }
        setPreviewCurrentTime(0);
        setRevealTriggeredAt(null);
        setRevealImageOpacity(0);
        setPreviewState('poster');
    };

    const handlePreviewClick = () => {
        if (previewState === 'poster') {
            playPreview(true);
            return;
        }
        if (previewState === 'playing') {
            pausePreview();
            return;
        }
        if (previewState === 'paused') {
            playPreview(false);
            return;
        }
        replayPreview();
    };

    const togglePreviewAudio = () => {
        if (!audioRef.current || !hasMusic) return;
        if (previewAudioEnabled) {
            audioRef.current.pause();
            setPreviewAudioEnabled(false);
            return;
        }

        setPreviewAudioEnabled(true);
        if (previewState === 'playing') {
            audioRef.current.play().catch(() => setPreviewAudioEnabled(false));
        }
    };

    return (
        <aside className="or-preview-card">
            <span className="event-preview-label">Opening Reveal preview</span>
            <div
                className={[
                    'or-preview-frame',
                    `or-preview-frame-${previewState}`,
                    'or-preview-frame-crossfade',
                    revealLayerVisible ? 'or-preview-frame-reveal-visible' : '',
                ].filter(Boolean).join(' ')}
                role="button"
                tabIndex={0}
                aria-label="Opening Reveal preview frame"
                onClick={handlePreviewClick}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        handlePreviewClick();
                    }
                }}
            >
                {hasPoster ? (
                    <img className="or-preview-poster" src={resolveAssetPath(hero.posterSrc)} alt="" decoding="async" />
                ) : (
                    <div className="or-preview-empty">Poster image missing</div>
                )}
                {hasVideo && (
                    <video
                        ref={videoRef}
                        className="or-preview-video"
                        src={resolveAssetPath(hero.videoSrc)}
                        poster={resolveAssetPath(hero.posterSrc)}
                        muted
                        playsInline
                        preload="metadata"
                        onEnded={() => {
                            audioRef.current?.pause();
                            setRevealTriggeredAt(videoRef.current?.currentTime ?? null);
                            setRevealImageOpacity(skipRevealImage ? 0 : 1);
                            setPreviewState('revealed');
                        }}
                    />
                )}
                {hasMusic && (
                    <>
                        <audio ref={audioRef} src={resolvedMusicSrc} preload="metadata" loop />
                        <button
                            className={`or-preview-audio-toggle ${previewAudioEnabled ? 'is-on' : ''}`}
                            type="button"
                            aria-pressed={previewAudioEnabled}
                            aria-label={previewAudioEnabled ? 'Turn preview music off' : 'Turn preview music on'}
                            onClick={(event) => {
                                event.stopPropagation();
                                togglePreviewAudio();
                            }}
                        >
                            Music {previewAudioEnabled ? 'On' : 'Off'}
                        </button>
                    </>
                )}
                <div className="or-preview-scrim" />
                {previewState === 'poster' && (
                    <div className="or-preview-cta">
                        <button
                            type="button"
                            onClick={(event) => {
                                event.stopPropagation();
                                playPreview(true);
                            }}
                        >
                            {hero.revealCtaText || 'Tap to Reveal'}
                        </button>
                    </div>
                )}
                {previewState === 'paused' && (
                    <div className="or-preview-paused">
                        <span>Paused</span>
                        <strong>Tap to resume</strong>
                    </div>
                )}
                {revealLayerVisible && (
                    <div
                        className="or-preview-image-stage"
                        style={{ opacity: previewState === 'revealed' ? 1 : revealImageOpacity }}
                    >
                        {hasRevealImage ? (
                            <img src={revealedImageSrc} alt={revealedImageAlt} decoding="async" />
                        ) : (
                            <div className="or-preview-empty">Revealed image missing</div>
                        )}
                        {previewState === 'revealed' && (
                            <>
                                <OpeningRevealScrollPrompt compact />
                                <button
                                    className="or-preview-replay"
                                    type="button"
                                    onClick={(event) => {
                                        event.stopPropagation();
                                        replayPreview();
                                    }}
                                >
                                    Play Again
                                </button>
                            </>
                        )}
                    </div>
                )}
            </div>
            <div className="or-preview-meta">
                <strong>{revealStyleLabels[hero.revealStyle] ?? hero.revealStyle}</strong>
                <span>{revealImageTypeLabels[hero.revealImageType] ?? hero.revealImageType}</span>
                <p>Reveal image softly enters during the final {openingRevealCrossfadeSeconds.toFixed(2)}s of the video.</p>
                <p>
                    Preview clock: {previewCurrentTime.toFixed(2)}s
                    {revealTriggeredAt !== null ? ` / image triggered at ${revealTriggeredAt.toFixed(2)}s` : ''}
                </p>
                <p>Music is off by default in the editor. Use the in-frame control to hear it.</p>
                {musicTitle && <p>Music: {musicTitle}</p>}
            </div>
        </aside>
    );
}

function OurStoryPreview({
    couple,
}: {
    couple: SampleWeddingData['couple'];
}) {
    return (
        <aside className="story-preview-card">
            <span className="event-preview-label">Scaled preview of the Our Story section</span>
            <div className="story-preview-frame live-section-preview">
                {couple.enabled ? (
                    <Section2 couple={couple} />
                ) : (
                    <div className="story-preview-empty">Our Story section is hidden.</div>
                )}
            </div>
        </aside>
    );
}

function SectionBackgroundPicker({
    label,
    value,
    onChange,
    uploadedMedia,
    pendingRemovalIds,
    isMediaUploading,
    isMediaLoading,
    mediaSetupRequired,
    mediaUploadDisabled,
    onUploadMedia,
    onDeleteMedia,
    isMediaInUse,
}: {
    label: string;
    value: string;
    onChange: (imageSrc: string) => void;
    uploadedMedia: WeddingMediaAsset[];
    pendingRemovalIds: ReadonlySet<string>;
    isMediaUploading: boolean;
    isMediaLoading: boolean;
    mediaSetupRequired: boolean;
    mediaUploadDisabled: boolean;
    onUploadMedia: (file: File) => void;
    onDeleteMedia: (asset: WeddingMediaAsset) => void;
    isMediaInUse: (asset: WeddingMediaAsset) => boolean;
}) {
    const isCardImage = label === 'Card image';
    const imageControls = (
        <>
            <div className="section-background-picker-header">
                <p>{isCardImage ? 'Choose a preset or upload a photo for the sharing card.' : 'Choose a background for this section.'}</p>
            </div>
            <div className="section-background-option-grid">
                {sectionBackgroundPresets.map((option) => {
                    const selected = (value || '') === option.imageSrc;
                    return (
                        <button
                            key={option.key}
                            className={['section-background-option', selected ? 'selected' : '', option.imageSrc ? '' : 'plain'].filter(Boolean).join(' ')}
                            type="button"
                            onClick={() => onChange(option.imageSrc)}
                        >
                            {option.imageSrc ? <img src={resolveAssetPath(option.imageSrc)} alt="" loading="lazy" decoding="async" /> : <span className="section-background-plain-swatch" />}
                            <strong>{isCardImage && !option.imageSrc ? 'Default image' : option.label}</strong>
                            <span>{isCardImage && !option.imageSrc ? 'Opening image or Shaadi Nyota logo' : option.helper}</span>
                        </button>
                    );
                })}
            </div>
            <WeddingMediaLibrary
                assets={uploadedMedia}
                pendingRemovalIds={pendingRemovalIds}
                selectedSrc={value}
                isUploading={isMediaUploading}
                isLoading={isMediaLoading}
                setupRequired={mediaSetupRequired}
                disabled={mediaUploadDisabled}
                previewShape="flexible"
                onUpload={onUploadMedia}
                onSelect={(asset) => onChange(asset.publicUrl)}
                onDelete={onDeleteMedia}
                isInUse={isMediaInUse}
            />
        </>
    );
    return isCardImage ? (
        <section className="section-background-picker link-card-image-picker" aria-labelledby="link-card-image-heading">
            <h3 id="link-card-image-heading">Choose card image</h3>
            {imageControls}
        </section>
    ) : (
        <details className="workspace-fold section-background-picker">
            <summary>{`Appearance · ${label}`}</summary>
            {imageControls}
        </details>
    );
}
function ClosingGalleryPreview({
    closing,
}: {
    closing: SampleWeddingData['closing'];
}) {
    return (
        <aside className="closing-preview-card">
            <span className="event-preview-label">Scaled preview of the Closing Gallery section</span>
            <div className="closing-preview-frame live-section-preview">
                <Section5 closing={closing} />
            </div>
        </aside>
    );
}

function WebsiteActivationIcon({
    state,
    size = 20,
}: {
    state: WebsiteActivationState;
    size?: number;
}) {
    if (state === 'live') return <CheckCircle2 size={size} strokeWidth={2} aria-hidden="true" />;
    if (state === 'verification-pending' || state === 'publishing-pending') {
        return <Clock3 size={size} strokeWidth={2} aria-hidden="true" />;
    }
    return <CircleAlert size={size} strokeWidth={2} aria-hidden="true" />;
}

function ManualPaymentCard({
    packageType,
    paymentStatus,
    whatsAppContext,
    onRequestVerification,
    isRequestingVerification,
}: {
    packageType: SampleWeddingData['wedding']['packageType'];
    paymentStatus: SampleWeddingData['wedding']['paymentStatus'];
    whatsAppContext: PaymentWhatsAppContext;
    onRequestVerification: () => void;
    isRequestingVerification?: boolean;
}) {
    const plan = packageDetails[packageType];
    const isPaid = paymentStatus === 'paid';
    const isPending = paymentStatus === 'manual_pending' || paymentStatus === 'ref_pending';
    const manualPaymentWhatsAppUrl = buildManualPaymentWhatsAppUrl(whatsAppContext);

    return (
        <section className={`manual-payment-card ${paymentStatus}`} id="manual-payment-details">
            <div className="manual-payment-header">
                <div>
                    <span className="manual-payment-eyebrow">Manual payment</span>
                    <h3>{isPaid ? 'Your Plan Is Active' : isPending ? 'Payment verification pending' : 'Complete Your Payment'}</h3>
                </div>
                <strong>{paymentStatusLabels[paymentStatus]}</strong>
            </div>
            <div className="manual-payment-plan">
                <span>{getPackageDisplayLabel(packageType)}</span>
            </div>
            <p>{paymentStatusDescriptions[paymentStatus]}</p>
            <ul>
                {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                ))}
            </ul>
            {!isPaid && !isPending && (
                <div className="manual-payment-instructions">
                    <strong>Manual Payment Required</strong>
                    {paymentConfig.instructions.map((instruction) => (
                        <p key={instruction}>{instruction}</p>
                    ))}
                    <p className="manual-payment-note">{paymentConfig.paymentNote}</p>
                </div>
            )}
            <div className="manual-payment-actions">
                {!isPaid && (
                    <a className="dashboard-primary-btn secondary" href={manualPaymentWhatsAppUrl} target="_blank" rel="noreferrer">
                        Contact on WhatsApp
                    </a>
                )}
                {!isPaid && !isPending && (
                    <button className="dashboard-primary-btn" type="button" disabled={isRequestingVerification} onClick={onRequestVerification}>
                        {isRequestingVerification ? 'Requesting…' : 'Request verification'}
                    </button>
                )}
            </div>
        </section>
    );
}

function RsvpUpgradeCard({ whatsAppContext }: { whatsAppContext: PaymentWhatsAppContext }) {
    const rsvpUpgradeWhatsAppUrl = buildRsvpUpgradeWhatsAppUrl({
        ...whatsAppContext,
        packageType: 'rsvp',
    });

    return (
        <section className="dashboard-upgrade-card">
            <p className="dashboard-eyebrow">Upgrade</p>
            <h3>Upgrade to Pro</h3>
            <p>
                Manage guests, event-wise invitations, RSVP responses, and meal preferences.
            </p>
            <p>
                If you have already paid for your current plan, you only need to pay the difference amount.
                After payment, request verification and our team will update your plan.
            </p>
            <a className="dashboard-primary-btn" href={rsvpUpgradeWhatsAppUrl} target="_blank" rel="noreferrer">
                Request Upgrade
            </a>
        </section>
    );
}

function RsvpPlanLockedPanel({
    title,
    whatsAppContext,
    onOnlineBilling,
}: {
    title: string;
    whatsAppContext: PaymentWhatsAppContext;
    onOnlineBilling?: () => void;
}) {
    return (
        <div className="dashboard-panel dashboard-locked-panel">
            <div>
                <p className="dashboard-eyebrow">Plan Locked</p>
                <h2>{title}</h2>
                <p>RSVP management is included in the Pro plan.</p>
                <p>
                    Upgrade to Pro to manage guest lists, event-wise invites,
                    RSVP responses, and meal preferences.
                </p>
            </div>
            {onOnlineBilling ? <button type="button" className="dashboard-primary-btn" onClick={onOnlineBilling}>View plan & billing</button>
                : <RsvpUpgradeCard whatsAppContext={whatsAppContext} />}
        </div>
    );
}

function EventVisualPicker({
    event,
    themeKey,
    onSelect,
    isAdminMode = false,
    persistenceKey,
    uploadedMedia,
    pendingRemovalIds,
    isMediaUploading,
    isMediaLoading,
    mediaSetupRequired,
    mediaUploadDisabled,
    onUploadMedia,
    onDeleteMedia,
    isMediaInUse,
}: {
    event: WeddingEvent;
    themeKey: string;
    onSelect: (visualKey: string) => void;
    isAdminMode?: boolean;
    persistenceKey: string;
    uploadedMedia: WeddingMediaAsset[];
    pendingRemovalIds: ReadonlySet<string>;
    isMediaUploading: boolean;
    isMediaLoading: boolean;
    mediaSetupRequired: boolean;
    mediaUploadDisabled: boolean;
    onUploadMedia: (file: File) => void;
    onDeleteMedia: (asset: WeddingMediaAsset) => void;
    isMediaInUse: (asset: WeddingMediaAsset) => boolean;
}) {
    const [isPickerOpen, setIsPickerOpenState] = useState(() => {
        try {
            return window.sessionStorage.getItem(persistenceKey) === event.id;
        } catch {
            return false;
        }
    });
    const setIsPickerOpen = (isOpen: boolean) => {
        setIsPickerOpenState(isOpen);
        try {
            if (isOpen) {
                window.sessionStorage.setItem(persistenceKey, event.id);
            } else if (window.sessionStorage.getItem(persistenceKey) === event.id) {
                window.sessionStorage.removeItem(persistenceKey);
            }
        } catch {
            // Keep the in-memory modal state when session storage is unavailable.
        }
    };
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [styleFilter, setStyleFilter] = useState('all');
    const recommendedVisual = getRecommendedVisualForEvent(event.eventName, event.eventKey, themeKey);
    const selectedVisual = getEventVisualByKey(event.eventVisualKey) ?? recommendedVisual;
    const selectedKey = event.eventVisualKey ?? '';
    const selectedVisualKey = selectedVisual?.key ?? selectedKey;
    const visibleEventVisuals = eventVisuals.filter((visual) => isAdminMode || visual.visibility !== 'admin');

    const categoryFilterOptions = [
        { key: 'all', label: 'All' },
        { key: 'haldi', label: 'Haldi' },
        { key: 'mehendi', label: 'Mehendi' },
        { key: 'sangeet', label: 'Sangeet / Music' },
        { key: 'wedding', label: 'Wedding / Nikaah' },
        { key: 'reception', label: 'Reception / Walima' },
        { key: 'generic', label: 'Generic' },
        ...(isAdminMode ? [{ key: 'custom', label: 'Custom' }] : []),
    ];
    const availableStyles = Array.from(new Set(
        visibleEventVisuals
            .map((visual) => visual.style)
            .filter((style): style is string => Boolean(style))
    )).sort((a, b) => (
        (eventVisualStyleLabels[a] ?? a).localeCompare(eventVisualStyleLabels[b] ?? b)
    ));
    const styleFilterOptions = [
        { key: 'all', label: 'All styles' },
        ...availableStyles.map((style) => ({
            key: style,
            label: eventVisualStyleLabels[style] ?? style,
        })),
    ];
    const filteredVisuals = categoryFilter === 'all'
        ? visibleEventVisuals
        : visibleEventVisuals.filter((visual) => visual.eventType === categoryFilter);
    const styleFilteredVisuals = styleFilter === 'all'
        ? filteredVisuals
        : filteredVisuals.filter((visual) => visual.style === styleFilter);
    const previewEvent = {
        ...event,
        eventName: event.eventName || 'Wedding Event',
        date: event.date || 'Date',
        startTime: event.startTime || 'Time',
        venueName: event.venueName || 'Venue name',
        city: event.city || 'City',
    };
    const previewGuest: WeddingGuest = {
        id: 'event-editor-preview-guest',
        guestName: 'Preview Guest',
        phone: '',
        invitedCount: 1,
        category: 'Preview',
        inviteCode: 'preview',
        invitedEventIds: [previewEvent.id],
        invitedEventCounts: { [previewEvent.id]: 1 },
    };

    return (
        <div className="event-visual-picker">
            <div>
                <span className="event-preview-label">Scaled preview of the event section</span>
                <div className="event-live-preview">
                    <div className="event-live-preview-surface phone-canvas">
                        <Theme1EventPreviewSection
                            event={previewEvent}
                            guest={previewGuest}
                            showParticles={false}
                        />
                    </div>
                </div>
            </div>

            <div className="event-visual-picker-summary">
                <div>
                    <span>Selected visual</span>
                    <strong>{selectedKey ? selectedVisual?.label ?? 'Selected visual' : 'Auto recommendation'}</strong>
                    <p>{selectedKey ? 'This visual is saved with the event.' : recommendedVisual ? `Auto uses ${recommendedVisual.label}.` : 'Auto uses the fallback visual.'}</p>
                    <p>
                        Animation: {getEventAnimationLabel(event.eventAnimationKey)}
                        {isEventAnimationRecommended(event.eventAnimationKey, event.eventKey, event.eventName) ? ' (recommended)' : ''}
                    </p>
                </div>
                {visibleEventVisuals.length > 0 && (
                    <button
                        className="dashboard-primary-btn secondary"
                        type="button"
                        onClick={() => setIsPickerOpen(true)}
                    >
                        Change Visual
                    </button>
                )}
            </div>

            {visibleEventVisuals.length === 0 && (
                <p className="dashboard-note compact">
                    Event visual cards will appear here when assets are available.
                </p>
            )}

            {isPickerOpen && visibleEventVisuals.length > 0 && (
                <div className="event-visual-modal-backdrop" role="presentation" onClick={() => setIsPickerOpen(false)}>
                    <div
                        className="event-visual-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Choose event visual"
                        onClick={(clickEvent) => clickEvent.stopPropagation()}
                    >
                        <div className="event-visual-modal-header">
                            <div>
                                <span>Choose event visual</span>
                                <strong>{event.eventName || 'Wedding Event'}</strong>
                            </div>
                            <button type="button" onClick={() => setIsPickerOpen(false)}>Close</button>
                        </div>

                        <div className="event-visual-filter-group">
                            <span>Event category</span>
                            <div className="event-visual-filters" role="list" aria-label="Filter event visuals by category">
                                {categoryFilterOptions.map((filter) => (
                                    <button
                                        key={filter.key}
                                        className={categoryFilter === filter.key ? 'active' : ''}
                                        type="button"
                                        onClick={() => setCategoryFilter(filter.key)}
                                    >
                                        {filter.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div className="event-visual-filter-group">
                            <span>Style</span>
                            <div className="event-visual-filters" role="list" aria-label="Filter event visuals by style">
                                {styleFilterOptions.map((filter) => (
                                    <button
                                        key={filter.key}
                                        className={styleFilter === filter.key ? 'active' : ''}
                                        type="button"
                                        onClick={() => setStyleFilter(filter.key)}
                                    >
                                        {filter.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <WeddingMediaLibrary
                            assets={uploadedMedia}
                            pendingRemovalIds={pendingRemovalIds}
                            selectedSrc={selectedKey}
                            isUploading={isMediaUploading}
                            isLoading={isMediaLoading}
                            setupRequired={mediaSetupRequired}
                            disabled={mediaUploadDisabled}
                            onUpload={onUploadMedia}
                            onSelect={(asset) => {
                                onSelect(asset.publicUrl);
                                setIsPickerOpen(false);
                            }}
                            onDelete={onDeleteMedia}
                            isInUse={isMediaInUse}
                        />

                        <div className="event-visual-card-grid modal-grid">
                            <EventVisualCard
                                visual={recommendedVisual}
                                label="Auto recommendation"
                                helper={recommendedVisual ? `${eventVisualStyleLabels[recommendedVisual.style ?? ''] ?? recommendedVisual.style ?? 'Style'} / ${recommendedVisual.label}` : 'Uses fallback visual'}
                                selected={!selectedKey}
                                onClick={() => {
                                    onSelect('');
                                    setIsPickerOpen(false);
                                }}
                            />
                            {styleFilteredVisuals.map((visual) => (
                                <EventVisualCard
                                    key={visual.key}
                                    visual={visual}
                                    label={visual.label}
                                    helper={`${eventVisualStyleLabels[visual.style ?? ''] ?? visual.style ?? 'Style'} / ${eventTypeLabels[visual.eventType] ?? visual.eventType}`}
                                    selected={selectedVisualKey === visual.key}
                                    onClick={() => {
                                        onSelect(visual.key);
                                        setIsPickerOpen(false);
                                    }}
                                />
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function EventVisualCard({
    visual,
    label,
    helper,
    selected,
    onClick,
}: {
    visual?: EventVisual;
    label: string;
    helper: string;
    selected: boolean;
    onClick: () => void;
}) {
    return (
        <button
            className={`event-visual-card ${selected ? 'selected' : ''}`}
            type="button"
            onClick={onClick}
        >
            {visual ? (
                <img
                    src={resolveAssetPath(visual.thumbnailSrc ?? visual.imageSrc)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    onError={(event) => {
                        if (event.currentTarget.dataset.fallbackApplied) return;
                        event.currentTarget.dataset.fallbackApplied = 'true';
                        event.currentTarget.src = resolveAssetPath(visual.imageSrc);
                    }}
                />
            ) : (
                <span className="event-visual-card-empty">Auto</span>
            )}
            <strong>{label}</strong>
            <span>{helper}</span>
        </button>
    );
}

function GuestCsvValidationPanel({
    analysis,
    mode,
    currentGuestCount,
    onDownloadIssues,
}: {
    analysis: GuestCsvAnalysis;
    mode: CsvImportMode;
    currentGuestCount: number;
    onDownloadIssues: () => void;
}) {
    const errors = analysis.issues.filter((issue) => issue.level === 'error');
    const warnings = analysis.issues.filter((issue) => issue.level === 'warning');
    const hasErrors = errors.length > 0;
    const renderIssueList = (issues: GuestCsvIssue[]) => (
        <>
            <ul>
                {issues.slice(0, 25).map((issue, index) => (
                    <li key={`${issue.level}-${issue.row ?? 'file'}-${issue.column ?? 'general'}-${index}`}>
                        <span>{formatGuestCsvIssue(issue)}</span>
                        {issue.value && <code>{issue.value.slice(0, 100)}</code>}
                    </li>
                ))}
            </ul>
            {issues.length > 25 && (
                <p>{(issues.length - 25).toLocaleString()} additional issue{issues.length - 25 === 1 ? '' : 's'} are included in the downloadable report.</p>
            )}
        </>
    );

    return (
        <section className={`csv-validation-panel${hasErrors ? ' has-errors' : ' is-ready'}`} aria-live="polite">
            <div className="csv-validation-header">
                <div>
                    <strong>
                        {hasErrors
                            ? 'Fix the issues below, then upload your CSV again.'
                            : `${analysis.validRows.toLocaleString()} guest ${analysis.validRows === 1 ? 'entry is' : 'entries are'} ready to import`}
                    </strong>
                </div>
                {analysis.issues.length > 0 && (
                    <button className="dashboard-primary-btn secondary" type="button" onClick={onDownloadIssues}>
                        Download issue report
                    </button>
                )}
            </div>

            {!hasErrors && <p>After import, your guest list will have {analysis.resultingGuestEntries.toLocaleString()} guest entries and {analysis.resultingPeople.toLocaleString()} people.</p>}

            {analysis.phoneNormalizations.length > 0 && (
                <details className="csv-issue-group csv-phone-normalizations">
                    <summary>Phone formatting changes ({analysis.phoneNormalizations.length.toLocaleString()})</summary>
                    <ul>
                        {analysis.phoneNormalizations.slice(0, 10).map((item) => (
                            <li key={`phone-normalization-${item.row}`}>
                                <span>Row {item.row}: {item.input}</span>
                                <code>{item.canonical}</code>
                            </li>
                        ))}
                    </ul>
                    {analysis.phoneNormalizations.length > 10 && (
                        <p>{(analysis.phoneNormalizations.length - 10).toLocaleString()} additional phone number{analysis.phoneNormalizations.length - 10 === 1 ? '' : 's'} will also be normalized.</p>
                    )}
                </details>
            )}

            {mode === 'replace' && !hasErrors && (
                <div className="csv-replace-notice">
                    <strong>Replace mode changes the complete guest list.</strong>
                    <p>
                        {analysis.preservedGuests.toLocaleString()} of {currentGuestCount.toLocaleString()} existing personalized link{currentGuestCount === 1 ? '' : 's'} matched safely.
                        {' '}Guests missing from this file will be deleted with their event assignments and RSVP responses after confirmation.
                    </p>
                </div>
            )}

            {errors.length > 0 && (
                <details className="csv-issue-group" open>
                    <summary>Issues to fix ({errors.length.toLocaleString()})</summary>
                    {renderIssueList(errors)}
                </details>
            )}
            {warnings.length > 0 && (
                <details className="csv-issue-group csv-issue-warnings" open={!hasErrors}>
                    <summary>Warnings ({warnings.length.toLocaleString()})</summary>
                    {renderIssueList(warnings)}
                </details>
            )}
            {!hasErrors && warnings.length === 0 && (
                <p className="csv-validation-clear">No data problems were found. The import will still be applied through the transactional save.</p>
            )}
        </section>
    );
}

function TextField({
    label,
    value,
    error,
    multiline = false,
    rows = 2,
    readOnly = false,
    onChange,
}: {
    label: string;
    value: string;
    error?: string;
    multiline?: boolean;
    rows?: number;
    readOnly?: boolean;
    onChange: (value: string) => void;
}) {
    return (
        <label className={`dashboard-field ${error ? 'has-error' : ''}`}>
            <span>{label}</span>
            {multiline ? (
                <textarea value={value} rows={rows} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} />
            ) : (
                <input value={value} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} />
            )}
            {error && <em>{error}</em>}
        </label>
    );
}

function ToggleField({
    label,
    checked,
    helperText,
    onLabel = 'On',
    offLabel = 'Off',
    onChange,
}: {
    label: string;
    checked: boolean;
    helperText?: string;
    onLabel?: string;
    offLabel?: string;
    onChange: (checked: boolean) => void;
}) {
    const stateLabel = checked ? onLabel : offLabel;

    return (
        <label className={`dashboard-toggle-field${checked ? ' is-enabled' : ''}`}>
            <span className="dashboard-toggle-copy">
                <strong>{label}</strong>
                {helperText && <small>{helperText}</small>}
            </span>
            <span className="dashboard-toggle-control">
                <span className="dashboard-toggle-status" aria-hidden="true">{stateLabel}</span>
                <span className="dashboard-toggle-switch">
                    <input
                        type="checkbox"
                        role="switch"
                        aria-label={`${label}: ${stateLabel}`}
                        checked={checked}
                        onChange={(event) => onChange(event.target.checked)}
                    />
                    <span className="dashboard-toggle-track" aria-hidden="true">
                        <span className="dashboard-toggle-thumb" />
                    </span>
                </span>
            </span>
        </label>
    );
}
function SelectField({
    label,
    value,
    options,
    optionLabels,
    onChange,
}: {
    label: string;
    value: string;
    options: string[];
    optionLabels?: Record<string, string>;
    onChange: (value: string) => void;
}) {
    return (
        <label className="dashboard-field">
            <span>{label}</span>
            <select value={value} onChange={(event) => onChange(event.target.value)}>
                {options.map((option) => (
                    <option key={option} value={option}>
                        {optionLabels?.[option] ?? option}
                    </option>
                ))}
            </select>
        </label>
    );
}

function GuestContactDetails({ guest }: { guest: WeddingGuest }) {
    return (
        <dl className="guest-identity-details">
            <div><dt>Phone</dt><dd>{guest.phone || 'No number'}</dd></div>
            <div><dt>Category</dt><dd>{guest.category || 'Uncategorized'}</dd></div>
            <div><dt>Family size</dt><dd>{guest.invitedCount}</dd></div>
        </dl>
    );
}

function GuestRowEditButton({ label, ariaLabel, onClick, expanded }: {
    label: string;
    ariaLabel: string;
    onClick: () => void;
    expanded?: boolean;
}) {
    const Icon = expanded ? Check : Pencil;
    return (
        <button className="guest-row-edit-button" type="button" aria-label={ariaLabel} aria-expanded={expanded} onClick={onClick}>
            <Icon size={13} strokeWidth={1.7} aria-hidden="true" />
            {label}
        </button>
    );
}

function LinkSharePreview({ wedding }: { wedding: SampleWeddingData }) {
    const coupleName = wedding.couple.displayName
        || [wedding.couple.groomName, wedding.couple.brideName].filter(Boolean).join(' & ')
        || 'Wedding';
    const title = wedding.whatsapp.previewTitle.trim() || wedding.wedding.pageTitle.trim() || `${coupleName} Invitation`;
    const description = wedding.whatsapp.previewDescription.trim()
        || `You are invited to celebrate ${coupleName}. Open your personalized wedding invitation.`;
    const imageSrc = wedding.whatsapp.previewImageSrc || wedding.hero.revealImageSrc;

    return (
        <section className="link-share-preview" aria-labelledby="link-share-preview-heading">
            <h3 id="link-share-preview-heading">Live card preview</h3>
            <div className="link-share-card">
                <img src={resolveAssetPath(imageSrc || '/assets/brand/shaadi-nyota-logo.png')}
                    className={imageSrc ? undefined : 'link-share-default-image'} alt="" />
                <div className="link-share-card-copy">
                    <span>{window.location.hostname}</span>
                    <strong>{title}</strong>
                    <p>{description}</p>
                </div>
            </div>
            <p className="link-preview-note">This preview updates as you edit. Save changes to update the shared card. Messaging apps may crop the image or shorten the text.</p>
        </section>
    );
}

function RsvpTable({
    title,
    helperText,
    firstColumn,
    columns,
    highlightColumn,
    emptyText,
    rows,
    actions,
    pendingUnit = 'seats',
}: {
    title: string;
    helperText?: string;
    firstColumn: string;
    columns: string[];
    highlightColumn?: number;
    emptyText: string;
    rows: { id: string; label: string; values: (number | string)[]; pendingAction?: () => void }[];
    actions?: ReactNode;
    pendingUnit?: string;
}) {
    return (
        <div className="rsvp-analytics-section">
            <div className="rsvp-report-heading"><h3>{title}</h3>{actions}</div>
            {rows.length > 0 ? (
                <>
                    {helperText && <p className="rsvp-table-helper">{helperText}</p>}
                    <div className="rsvp-table-wrap">
                        <table className="rsvp-analytics-table" role="table" aria-label={title}>
                            <thead role="rowgroup">
                                <tr role="row">
                                    <th scope="col" role="columnheader">{firstColumn}</th>
                                    {columns.map((heading) => <th key={heading} scope="col" role="columnheader">{heading}</th>)}
                                </tr>
                            </thead>
                            <tbody role="rowgroup">
                                {rows.map(({ id, label, values, pendingAction }) => (
                                    <tr key={id} role="row">
                                        <th scope="row" role="rowheader">{label}</th>
                                        {values.map((value, index) => (
                                            <td key={columns[index]} role="cell" className={index === highlightColumn ? 'rsvp-confirmed-cell' : undefined}>
                                                <span className="rsvp-cell-label" aria-hidden="true">{columns[index]}</span>
                                                {pendingAction && index === values.length - 1 ? (
                                                    <button type="button" className="rsvp-pending-link" onClick={pendingAction}
                                                        aria-label={`${value.toLocaleString()} ${pendingUnit} awaiting a reply for ${label}. View guest list.`}>{value.toLocaleString()}</button>
                                                ) : value.toLocaleString()}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </>
            ) : <p className="dashboard-note">{emptyText}</p>}
        </div>
    );
}













