import { useEffect, useMemo, useRef, useState } from 'react';
import './Admin.css';
import { RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../context/authContextState';
import {
    activePackageTypes,
    DEFAULT_GUEST_RECORD_LIMIT,
    DEFAULT_INVITEE_LIMIT,
    MAX_GUEST_RECORD_LIMIT,
    MAX_INVITEE_LIMIT,
    getPackageDisplayLabel,
    getThemeDisplayLabel,
    mockAdminWeddingsStorageKey,
    mockDashboardDraftStorageKey,
    mockRsvpResponsesStorageKey,
    packageDisplayLabels,
    sampleWeddings,
    type PackageType,
    type PaymentStatus,
    type SampleWeddingData,
    type StoredRsvpResponse,
    type WeddingStatus,
} from '../data/sampleWeddingData';
import { packageDetails, paymentStatusLabels } from '../data/paymentConfig';
import { deleteAdminWedding } from '../lib/adminWeddingManagement';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { readPagedRows } from '../lib/pagedRows';

type WebsiteStatus = 'draft' | 'published' | 'suspended';
type PaymentFilter = 'all' | PaymentStatus;
type WebsiteStatusFilter = 'all' | WebsiteStatus;
type AdminDataSource = 'supabase' | 'mock';

type SettingsFocus = "payment" | "website" | null;

interface SupabaseWeddingRow {
    id: string;
    owner_id: string | null;
    slug: string;
    package_type: PackageType;
    status: WebsiteStatus;
    payment_status: PaymentStatus;
    bride_name: string | null;
    groom_name: string | null;
    display_name: string | null;
    guest_record_limit: number | null;
    invitee_limit: number | null;
    page_title: string | null;
    theme_key: string | null;
    published_at: string | null;
    created_at: string | null;
}

interface AdminWeddingRecord {
    id: string;
    slug: string;
    packageType: PackageType;
    paymentStatus: PaymentStatus;
    websiteStatus: WebsiteStatus;
    displayName: string;
    pageTitle: string;
    themeKey: string;
    createdAt: string | null;
    publishedAt: string | null;
    guestCount: number | null;
    invitedCount: number | null;
    responseCount: number | null;
    eventCount: number | null;
    guestRecordLimit: number;
    inviteeLimit: number;
}

const getAdminPackageOptions = (currentPackageType?: PackageType) => {
    const options = [...activePackageTypes];
    if (currentPackageType && !options.includes(currentPackageType)) {
        options.push(currentPackageType);
    }
    return options;
};

const cloneWedding = (wedding: SampleWeddingData): SampleWeddingData => (
    JSON.parse(JSON.stringify(wedding)) as SampleWeddingData
);

const getFallbackPaymentStatus = (status: WeddingStatus): PaymentStatus => (
    status === 'paid' || status === 'published' ? 'paid' : 'unpaid'
);

const getWebsiteStatus = (status: WeddingStatus): WebsiteStatus => {
    if (status === 'published') return 'published';
    if (status === 'suspended') return 'suspended';
    return 'draft';
};

const normalizeAdminWedding = (wedding: SampleWeddingData): SampleWeddingData => {
    const sample = sampleWeddings.find((sampleWedding) => sampleWedding.wedding.slug === wedding.wedding.slug);
    const defaults = sample ? cloneWedding(sample) : cloneWedding(sampleWeddings[0]);

    return {
        ...defaults,
        ...wedding,
        wedding: {
            ...defaults.wedding,
            ...wedding.wedding,
            paymentStatus: wedding.wedding.paymentStatus ?? getFallbackPaymentStatus(wedding.wedding.status),
        },
        hero: {
            ...defaults.hero,
            ...wedding.hero,
        },
        music: {
            ...defaults.music,
            ...wedding.music,
        },
        couple: {
            ...defaults.couple,
            ...wedding.couple,
        },
        rsvp: {
            ...defaults.rsvp,
            ...wedding.rsvp,
            responseOptions: {
                ...defaults.rsvp.responseOptions,
                ...wedding.rsvp.responseOptions,
            },
            mealOptions: {
                ...defaults.rsvp.mealOptions,
                ...wedding.rsvp.mealOptions,
            },
            guests: wedding.rsvp.guests ?? defaults.rsvp.guests,
        },
        events: wedding.events?.length ? wedding.events : defaults.events,
        closing: {
            ...defaults.closing,
            ...wedding.closing,
        },
    };
};

const loadDashboardDraft = () => {
    try {
        const draft = window.localStorage.getItem(mockDashboardDraftStorageKey);
        return draft ? normalizeAdminWedding(JSON.parse(draft) as SampleWeddingData) : undefined;
    } catch {
        return undefined;
    }
};

const mergeDashboardDraft = (records: SampleWeddingData[]) => {
    const draft = loadDashboardDraft();
    if (!draft) return records;

    const existingRecord = records.find((record) => record.wedding.slug === draft.wedding.slug);
    const draftWithAdminFields: SampleWeddingData = {
        ...draft,
        wedding: {
            ...draft.wedding,
            packageType: existingRecord?.wedding.packageType ?? draft.wedding.packageType,
            status: existingRecord?.wedding.status ?? draft.wedding.status,
            paymentStatus: existingRecord?.wedding.paymentStatus ?? draft.wedding.paymentStatus,
        },
    };

    if (existingRecord) {
        return records.map((record) => (
            record.wedding.slug === draft.wedding.slug ? draftWithAdminFields : record
        ));
    }

    return [...records, draftWithAdminFields];
};

const loadMockWeddings = () => {
    try {
        const savedWeddings = window.localStorage.getItem(mockAdminWeddingsStorageKey);
        const parsedWeddings = savedWeddings
            ? JSON.parse(savedWeddings) as SampleWeddingData[]
            : sampleWeddings.map(cloneWedding);
        return mergeDashboardDraft(parsedWeddings.map(normalizeAdminWedding));
    } catch {
        window.localStorage.removeItem(mockAdminWeddingsStorageKey);
        return mergeDashboardDraft(sampleWeddings.map(cloneWedding));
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

const mockWeddingToRecord = (wedding: SampleWeddingData, rsvpResponses: StoredRsvpResponse[]): AdminWeddingRecord => ({
    id: wedding.wedding.slug,
    slug: wedding.wedding.slug,
    packageType: wedding.wedding.packageType,
    paymentStatus: getFallbackPaymentStatus(wedding.wedding.status),
    websiteStatus: getWebsiteStatus(wedding.wedding.status),
    displayName: wedding.couple.displayName,
    pageTitle: wedding.wedding.pageTitle,
    themeKey: wedding.wedding.themeKey,
    createdAt: null,
    publishedAt: null,
    guestCount: wedding.rsvp.guests.length,
    invitedCount: wedding.rsvp.guests.reduce((total, guest) => total + guest.invitedCount, 0),
    responseCount: rsvpResponses.filter((response) => response.weddingSlug === wedding.wedding.slug).length,
    eventCount: wedding.events.length,
    guestRecordLimit: wedding.wedding.guestRecordLimit ?? DEFAULT_GUEST_RECORD_LIMIT,
    inviteeLimit: wedding.wedding.inviteeLimit ?? DEFAULT_INVITEE_LIMIT,
});

const supabaseWeddingToRecord = (
    wedding: SupabaseWeddingRow,
    counts: { guestCount?: number | null; invitedCount?: number | null; responseCount?: number | null; eventCount?: number | null } = {}
): AdminWeddingRecord => {
    const displayName = wedding.display_name || [wedding.groom_name, wedding.bride_name].filter(Boolean).join(' & ') || 'Untitled wedding';

    return {
        id: wedding.id,
        slug: wedding.slug,
        packageType: wedding.package_type,
        paymentStatus: wedding.payment_status,
        websiteStatus: wedding.status,
        displayName,
        pageTitle: wedding.page_title || `${displayName} | Shaadi Nyota`,
        themeKey: wedding.theme_key || 'palace-door-opening',
        createdAt: wedding.created_at,
        publishedAt: wedding.published_at,
        guestCount: counts.guestCount ?? null,
        invitedCount: counts.invitedCount ?? null,
        responseCount: counts.responseCount ?? null,
        eventCount: counts.eventCount ?? null,
        guestRecordLimit: wedding.guest_record_limit ?? DEFAULT_GUEST_RECORD_LIMIT,
        inviteeLimit: wedding.invitee_limit ?? DEFAULT_INVITEE_LIMIT,
    };
};

const formatDate = (value: string | null) => {
    if (!value) return 'Not available';
    return new Date(value).toLocaleDateString();
};

function showSettingsDialog(dialog: HTMLDialogElement | null) {
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>('[data-settings-focus]')?.focus({ preventScroll: true });
}

export default function Admin({ authNotice }: { authNotice?: string }) {
    const { user, profile, isConfigured, signOut } = useAuth();
    const userId = user?.id;
    const [mockWeddings, setMockWeddings] = useState<SampleWeddingData[]>(loadMockWeddings);
    const [adminWeddings, setAdminWeddings] = useState<AdminWeddingRecord[]>([]);
    const [dataSource, setDataSource] = useState<AdminDataSource>(isSupabaseConfigured ? 'supabase' : 'mock');
    const [rsvpResponses, setRsvpResponses] = useState<StoredRsvpResponse[]>(loadStoredRsvpResponses);
    const [saveStatus, setSaveStatus] = useState('Admin data ready');
    const [devWarning, setDevWarning] = useState('');
    const [isLoadingWeddings, setIsLoadingWeddings] = useState(isSupabaseConfigured);
    const latestLoad = useRef(0);
    const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
    const [settingsFocus, setSettingsFocus] = useState<SettingsFocus>(null);
    const [queue, setQueue] = useState<'all' | 'review' | 'publish' | 'live'>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [planFilter, setPlanFilter] = useState<'all' | PackageType>('all');
    const [showAdminFilters, setShowAdminFilters] = useState(false);
    const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
    const [websiteStatusFilter, setWebsiteStatusFilter] = useState<WebsiteStatusFilter>('all');
    const [weddingPendingDeletion, setWeddingPendingDeletion] = useState<AdminWeddingRecord | null>(null);
    const [deleteConfirmation, setDeleteConfirmation] = useState('');
    const [deleteError, setDeleteError] = useState('');
    const [isDeletingWedding, setIsDeletingWedding] = useState(false);

    const loadSupabaseWeddings = async () => {
        if (!supabase || !isSupabaseConfigured) {
            setDataSource('mock');
            setAdminWeddings(mockWeddings.map((wedding) => mockWeddingToRecord(wedding, rsvpResponses)));
            setDevWarning('Supabase env vars are missing, so admin is running with development fallback data.');
            return;
        }

        const loadId = ++latestLoad.current;
        const client = supabase;
        setIsLoadingWeddings(true);
        const { rows: weddings, error } = await readPagedRows<SupabaseWeddingRow>((from, to) => client
            .from('weddings')
            .select('id, owner_id, slug, package_type, status, payment_status, bride_name, groom_name, display_name, page_title, theme_key, guest_record_limit, invitee_limit, published_at, created_at')
            .order('created_at', { ascending: false }).order('id').range(from, to)
            .overrideTypes<SupabaseWeddingRow[], { merge: false }>());
        if (loadId !== latestLoad.current) return;

        if (error) {
            setIsLoadingWeddings(false);
            setDataSource('supabase');
            setAdminWeddings([]);
            console.warn('Could not load admin data', error);
            setDevWarning('Could not load admin data. Check admin RLS policies and try again.');
            setSaveStatus('Could not load admin data');
            return;
        }

        const weddingIds = weddings.map((wedding) => wedding.id);
        type Counts = { guestCount: number | null; invitedCount: number | null; responseCount: number | null; eventCount: number | null };
        const countMap = new Map<string, Counts>();
        weddingIds.forEach((id) => countMap.set(id, { guestCount: 0, invitedCount: 0, responseCount: 0, eventCount: 0 }));
        const countErrors: string[] = [];

        if (weddingIds.length) {
            const [guestsResult, responsesResult, eventsResult] = await Promise.all([
                readPagedRows<{ wedding_id: string; invited_count: number }>((from, to) => client.from('guests')
                    .select('wedding_id,invited_count').order('id').range(from, to)),
                readPagedRows<{ wedding_id: string }>((from, to) => client.from('rsvp_responses')
                    .select('wedding_id').order('id').range(from, to)),
                readPagedRows<{ wedding_id: string }>((from, to) => client.from('events')
                    .select('wedding_id').order('id').range(from, to)),
            ]);

            if (!guestsResult.error) {
                guestsResult.rows.forEach((guest) => {
                    const counts = countMap.get(guest.wedding_id as string);
                    if (!counts) return;
                    counts.guestCount = (counts.guestCount ?? 0) + 1;
                    counts.invitedCount = (counts.invitedCount ?? 0) + Number(guest.invited_count ?? 0);
                });
            } else {
                countMap.forEach(counts => { counts.guestCount = null; counts.invitedCount = null; });
                countErrors.push(`Guest counts failed: ${guestsResult.error}`);
            }

            if (!responsesResult.error) {
                responsesResult.rows.forEach((response) => {
                    const counts = countMap.get(response.wedding_id as string);
                    if (counts) counts.responseCount = (counts.responseCount ?? 0) + 1;
                });
            } else {
                countMap.forEach(counts => { counts.responseCount = null; });
                countErrors.push(`RSVP counts failed: ${responsesResult.error}`);
            }

            if (!eventsResult.error) {
                eventsResult.rows.forEach((event) => {
                    const counts = countMap.get(event.wedding_id as string);
                    if (counts) counts.eventCount = (counts.eventCount ?? 0) + 1;
                });
            } else {
                countMap.forEach(counts => { counts.eventCount = null; });
                countErrors.push(`Event counts failed: ${eventsResult.error}`);
            }
        }

        if (loadId !== latestLoad.current) return;
        setIsLoadingWeddings(false);
        setDataSource('supabase');
        setAdminWeddings(weddings.map((wedding) => supabaseWeddingToRecord(wedding, countMap.get(wedding.id))));
        const allVisibleWeddingsAreOwnedByAdmin = Boolean(
            profile?.role === 'admin' &&
            userId &&
            weddings.length > 0 &&
            weddings.every((wedding) => wedding.owner_id === userId)
        );
        const visibilityWarning = allVisibleWeddingsAreOwnedByAdmin
            ? 'Admin query is unscoped, but Supabase returned only weddings owned by this user. If other weddings exist, update RLS so admins can read all weddings.'
            : '';
        setDevWarning([visibilityWarning, ...countErrors].filter(Boolean).join(' '));
        setSaveStatus(countErrors.length ? 'Loaded weddings; some counts failed' : 'Loaded from Supabase');
    };

    useEffect(() => {
        document.title = 'Admin | Shaadi Nyota';
        setRsvpResponses(loadStoredRsvpResponses());
        const previousBodyOverflow = document.body.style.overflow;
        document.body.style.overflow = 'auto';

        return () => {
            document.body.style.overflow = previousBodyOverflow;
        };
    }, []);

    useEffect(() => {
        void loadSupabaseWeddings();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isConfigured, userId]);

    useEffect(() => {
        if (dataSource === 'mock') {
            setAdminWeddings(mockWeddings.map((wedding) => mockWeddingToRecord(wedding, rsvpResponses)));
        }
    }, [dataSource, mockWeddings, rsvpResponses]);

    const needsReview = (wedding: AdminWeddingRecord) => wedding.paymentStatus === 'manual_pending' || wedding.paymentStatus === 'ref_pending';
    const readyToPublish = (wedding: AdminWeddingRecord) => wedding.paymentStatus === 'paid' && wedding.websiteStatus === 'draft';
    const filteredSummaries = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        return adminWeddings.filter((wedding) => {
            const matchesSearch = !query || [wedding.displayName, wedding.slug].some((value) => (
                value.toLowerCase().includes(query)
            ));
            const matchesPlan = planFilter === 'all' || wedding.packageType === planFilter;
            const matchesPayment = paymentFilter === 'all' || wedding.paymentStatus === paymentFilter;
            const matchesWebsiteStatus = websiteStatusFilter === 'all' || wedding.websiteStatus === websiteStatusFilter;

            const matchesQueue = queue === 'all' || (queue === 'review' && needsReview(wedding))
                || (queue === 'publish' && readyToPublish(wedding)) || (queue === 'live' && wedding.websiteStatus === 'published');
            return matchesQueue && matchesSearch && matchesPlan && matchesPayment && matchesWebsiteStatus;
        });
    }, [adminWeddings, paymentFilter, planFilter, queue, searchQuery, websiteStatusFilter]);

    const persistMockWeddings = (nextWeddings: SampleWeddingData[]) => {
        setMockWeddings(nextWeddings);
        window.localStorage.setItem(mockAdminWeddingsStorageKey, JSON.stringify(nextWeddings));
        setSaveStatus('Saved fallback data');
    };

    const updateMockWedding = (
        slug: string,
        updater: (wedding: SampleWeddingData) => SampleWeddingData
    ) => {
        persistMockWeddings(mockWeddings.map((wedding) => (
            wedding.wedding.slug === slug ? updater(wedding) : wedding
        )));
    };

    const updateSupabaseWedding = async (id: string, values: Partial<SupabaseWeddingRow>) => {
        if (!supabase) return;

        const { data, error } = await supabase
            .from('weddings')
            .update(values)
            .eq('id', id)
            .select('id')
            .maybeSingle();

        if (error || !data) {
            setSaveStatus('Could not save');
            setDevWarning(`Wedding update failed: ${error?.message ?? 'The wedding is no longer available.'}`);
            return;
        }

        setSaveStatus('Saved to Supabase');
        await loadSupabaseWeddings();
    };

    const changePlan = (record: AdminWeddingRecord, packageType: PackageType) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { package_type: packageType } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                packageType,
            },
        }));
    };

    const changeGuestCapacity = (
        record: AdminWeddingRecord,
        field: 'guestRecordLimit' | 'inviteeLimit',
        rawValue: number
    ) => {
        const isGuestRecordLimit = field === 'guestRecordLimit';
        const currentUsage = isGuestRecordLimit ? record.guestCount : record.invitedCount;
        if (currentUsage === null) {
            setDevWarning('Guest counts are unavailable. Refresh the wedding list before changing limits.');
            return;
        }
        const maximum = isGuestRecordLimit ? MAX_GUEST_RECORD_LIMIT : MAX_INVITEE_LIMIT;
        const value = Math.max(currentUsage, Math.min(maximum, Math.floor(rawValue || currentUsage || 1)));
        if (value === record[field]) return;
        const column = isGuestRecordLimit ? 'guest_record_limit' : 'invitee_limit';

        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { [column]: value } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                [field]: value,
            },
        }));
    };
    const markPaid = (record: AdminWeddingRecord) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { payment_status: 'paid' } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                paymentStatus: 'paid',
                status: wedding.wedding.status === 'published' ? 'published' : 'draft',
            },
        }));
    };

    const markUnpaid = (record: AdminWeddingRecord) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { payment_status: 'unpaid', status: record.websiteStatus === 'suspended' ? 'suspended' : 'draft' } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                paymentStatus: 'unpaid',
                status: wedding.wedding.status === 'suspended' ? 'suspended' : 'draft',
            },
        }));
    };

    const publishWedding = (record: AdminWeddingRecord) => {
        if (record.paymentStatus !== 'paid') return;

        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, {
                status: 'published',
                published_at: new Date().toISOString(),
            } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                status: 'published',
            },
        }));
    };

    const unpublishWedding = (record: AdminWeddingRecord) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { status: 'draft' } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                status: 'draft',
            },
        }));
    };

    const suspendWedding = (record: AdminWeddingRecord) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { status: 'suspended' } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                status: 'suspended',
            },
        }));
    };

    const restoreWebsite = (record: AdminWeddingRecord) => {
        if (dataSource === 'supabase') {
            void updateSupabaseWedding(record.id, { status: 'draft' } as Partial<SupabaseWeddingRow>);
            return;
        }

        updateMockWedding(record.slug, (wedding) => ({
            ...wedding,
            wedding: {
                ...wedding.wedding,
                status: 'draft',
            },
        }));
    };

    const openDeleteWedding = (record: AdminWeddingRecord) => {
        setWeddingPendingDeletion(record);
        setDeleteConfirmation('');
        setDeleteError('');
    };

    const closeDeleteWedding = () => {
        if (isDeletingWedding) return;
        setWeddingPendingDeletion(null);
        setDeleteConfirmation('');
        setDeleteError('');
    };

    const confirmDeleteWedding = async () => {
        const record = weddingPendingDeletion;
        if (!record || deleteConfirmation.trim() !== record.slug) return;

        setIsDeletingWedding(true);
        setDeleteError('');

        if (dataSource === 'mock') {
            const nextWeddings = mockWeddings.filter((wedding) => wedding.wedding.slug !== record.slug);
            persistMockWeddings(nextWeddings);
            setExpandedSlug(null);
            setWeddingPendingDeletion(null);
            setDeleteConfirmation('');
            setSaveStatus('Deleted ' + record.slug + ' from fallback data');
            setIsDeletingWedding(false);
            return;
        }

        const result = await deleteAdminWedding(record.id, deleteConfirmation.trim());
        if (result.error) {
            setDeleteError(result.error);
            setDevWarning(result.detail ? 'Wedding deletion failed: ' + result.detail : '');
            setIsDeletingWedding(false);
            return;
        }

        setAdminWeddings((current) => current.filter((wedding) => wedding.id !== record.id));
        setExpandedSlug(null);
        setWeddingPendingDeletion(null);
        setDeleteConfirmation('');
        await loadSupabaseWeddings();
        setSaveStatus('Permanently deleted ' + record.slug);
        if (result.storageWarning) setDevWarning(result.storageWarning);
        setIsDeletingWedding(false);
    };

    const refreshData = () => {
        if (dataSource === 'supabase') {
            void loadSupabaseWeddings();
            return;
        }

        const nextWeddings = mergeDashboardDraft(mockWeddings.map(normalizeAdminWedding));
        persistMockWeddings(nextWeddings);
        setRsvpResponses(loadStoredRsvpResponses());
        setSaveStatus('Refreshed fallback data');
    };

    const selectedWedding = adminWeddings.find((wedding) => wedding.slug === expandedSlug);

    function openWeddingSettings(wedding: AdminWeddingRecord, focus: SettingsFocus = null) {
        setSettingsFocus(focus);
        setExpandedSlug(wedding.slug);
    }

    const handleLogout = async () => {
        const result = await signOut();
        if (result.error) {
            setDevWarning('Could not sign out. Please try again.');
            return;
        }
        window.location.href = '/login';
    };


    return (
        <main className="admin-page">
            <section className="admin-shell">
                <div className="admin-header">
                    <div>
                        <p className="admin-eyebrow">Shaadi Nyota</p>
                        <h1>Weddings</h1>
                        <p>Review payments, publish websites, and support couples.</p>
                        {authNotice && <p className="admin-auth-notice" role="status">{authNotice}</p>}
                    </div>
                    <div className="admin-header-actions">
                        <span role="status">{isLoadingWeddings ? 'Loading…' : saveStatus === 'Loaded from Supabase' ? '' : saveStatus}</span>
                        <button type="button" onClick={refreshData} disabled={isLoadingWeddings}>
                            <RefreshCw size={15} aria-hidden="true" /> Refresh
                        </button>
                        {isConfigured && (
                            <details className="admin-account"><summary>Account</summary><div><small>{user?.email}</small><button type="button" onClick={handleLogout}>Sign out</button></div></details>
                        )}
                    </div>
                </div>

                <nav className="admin-queue" aria-label="Wedding queue">
                    {([
                        ['all', 'All weddings', adminWeddings.length],
                        ['review', 'Needs payment review', adminWeddings.filter(needsReview).length],
                        ['publish', 'Ready to publish', adminWeddings.filter(readyToPublish).length],
                        ['live', 'Live', adminWeddings.filter((item) => item.websiteStatus === 'published').length],
                    ] as const).map(([id, label, count]) => (
                        <button key={id} type="button" aria-pressed={queue === id} onClick={() => setQueue(id)}>
                            {label} <span>{count}</span>
                        </button>
                    ))}
                </nav>

                <div className={"admin-filters" + (showAdminFilters ? " admin-filters-expanded" : "")}>
                    <label>
                        <span>Search</span>
                        <input
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            placeholder="Couple name or website address"
                        />
                    </label>
                    <button
                        className="admin-filter-toggle"
                        type="button"
                        aria-expanded={showAdminFilters}
                        aria-controls="admin-plan-filter admin-payment-filter admin-website-filter"
                        onClick={() => setShowAdminFilters((current) => !current)}
                    >
                        <SlidersHorizontal size={15} aria-hidden="true" /> Filters
                        {(planFilter !== "all" || paymentFilter !== "all" || websiteStatusFilter !== "all") && <span className="admin-filter-active">Active</span>}
                    </button>
                    <label className="admin-advanced-filter" id="admin-plan-filter">
                        <span>Plan</span>
                        <select value={planFilter} onChange={(event) => setPlanFilter(event.target.value as 'all' | PackageType)}>
                            <option value="all">All plans</option>
                            {getAdminPackageOptions().map((packageType) => (
                                <option key={packageType} value={packageType}>{getPackageDisplayLabel(packageType)}</option>
                            ))}
                        </select>
                    </label>
                    <label className="admin-advanced-filter" id="admin-payment-filter">
                        <span>Payment</span>
                        <select value={paymentFilter} onChange={(event) => setPaymentFilter(event.target.value as PaymentFilter)}>
                            <option value="all">All payment</option>
                            <option value="unpaid">{paymentStatusLabels.unpaid}</option>
                            <option value="manual_pending">{paymentStatusLabels.manual_pending}</option>
                            <option value="ref_pending">{paymentStatusLabels.ref_pending}</option>
                            <option value="paid">{paymentStatusLabels.paid}</option>
                        </select>
                    </label>
                    <label className="admin-advanced-filter" id="admin-website-filter">
                        <span>Website</span>
                        <select
                            value={websiteStatusFilter}
                            onChange={(event) => setWebsiteStatusFilter(event.target.value as WebsiteStatusFilter)}
                        >
                            <option value="all">All website status</option>
                            <option value="draft">draft</option>
                            <option value="published">published</option>
                            <option value="suspended">suspended</option>
                        </select>
                    </label>
                </div>

                <div className="admin-table-wrap">
                    <table className="admin-table" role="table" aria-label="Weddings">
                        <thead>
                            <tr>
                                <th scope="col">Couple</th>
                                <th scope="col">Plan</th>
                                <th scope="col">Payment</th>
                                <th scope="col">Website</th>
                                <th scope="col">Guest activity</th>
                                <th scope="col">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredSummaries.map((wedding) => (
                                <tr key={wedding.id} className={"admin-wedding-row" + (needsReview(wedding) ? " admin-payment-request-row" : "")}>
                                    <td className="admin-couple-cell">
                                        <a className="admin-wedding-link" href={'/admin/weddings/' + wedding.id}>{wedding.displayName}</a>
                                        <small>{wedding.slug}</small>
                                    </td>
                                    <td data-label="Plan">
                                        <StatusBadge tone="plan">{getPackageDisplayLabel(wedding.packageType)}</StatusBadge>
                                        <small className="admin-plan-price">{packageDetails[wedding.packageType].priceLabel}</small>
                                    </td>
                                    <td data-label="Payment"><StatusBadge tone={wedding.paymentStatus}>{paymentStatusLabels[wedding.paymentStatus]}</StatusBadge></td>
                                    <td data-label="Website"><StatusBadge tone={wedding.websiteStatus}>{wedding.websiteStatus === 'published' ? 'Live' : wedding.websiteStatus === 'suspended' ? 'Suspended' : 'Draft'}</StatusBadge><small>Created {formatDate(wedding.createdAt)}</small></td>
                                    <td data-label="Activity" className="admin-activity-cell">{wedding.guestCount ?? '—'} families · {wedding.invitedCount ?? '—'} invited<small>{wedding.responseCount ?? '—'} RSVPs</small></td>
                                    <td className="admin-actions-cell">
                                        <div className="admin-row-actions">
                                            {needsReview(wedding) && <button type="button" className="admin-next-action" onClick={() => openWeddingSettings(wedding, "payment")}>Review payment</button>}
                                            {readyToPublish(wedding) && <button type="button" className="admin-next-action" onClick={() => openWeddingSettings(wedding, "website")}>Review publish</button>}
                                            <button className="admin-manage-btn" type="button" onClick={() => openWeddingSettings(wedding)} aria-label={'Settings for ' + wedding.displayName}>Settings</button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    {filteredSummaries.length === 0 && (
                        <p className="admin-empty-state">
                            {adminWeddings.length === 0 ? 'No weddings found. Create your first wedding.' : 'No weddings match these filters.'}
                        </p>
                    )}
                </div>
                {devWarning && <details className="admin-data-details"><summary>Data details</summary><p>{devWarning}</p></details>}
            </section>
            {selectedWedding && (
                <dialog className="admin-wedding-dialog" aria-labelledby="wedding-settings-title"
                    ref={showSettingsDialog}
                    onClose={() => setExpandedSlug(null)}>
                    <header>
                        <div>
                            <h2 id="wedding-settings-title">{selectedWedding.displayName}</h2>
                            <p>Wedding settings</p>
                        </div>
                        <button type="button" onClick={(event) => event.currentTarget.closest("dialog")?.close()}>Close</button>
                    </header>
                    <div className="admin-settings-content">
                        <div className="admin-settings-fields">
                            <label className="admin-inline-field admin-settings-plan">
                                <span>Plan</span>
                                <select value={selectedWedding.packageType}
                                    onChange={(event) => changePlan(selectedWedding, event.target.value as PackageType)}>
                                    {getAdminPackageOptions(selectedWedding.packageType).map((packageType) => (
                                        <option key={packageType} value={packageType}>
                                            {packageDisplayLabels[packageType]} · {packageDetails[packageType].priceLabel}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label className="admin-inline-field">
                                <span>Guest entry limit</span>
                                <input key={selectedWedding.id + "-guest-limit-" + selectedWedding.guestRecordLimit}
                                    type="number"
                                    min={Math.max(1, selectedWedding.guestCount ?? 0)}
                                    disabled={selectedWedding.guestCount === null || isLoadingWeddings}
                                    max={MAX_GUEST_RECORD_LIMIT}
                                    defaultValue={selectedWedding.guestRecordLimit}
                                    onBlur={(event) => changeGuestCapacity(selectedWedding, "guestRecordLimit", Number(event.target.value))}
                                />
                            </label>
                            <label className="admin-inline-field">
                                <span>Total people limit</span>
                                <input key={selectedWedding.id + "-invitee-limit-" + selectedWedding.inviteeLimit}
                                    type="number"
                                    min={Math.max(1, selectedWedding.invitedCount ?? 0)}
                                    disabled={selectedWedding.invitedCount === null || isLoadingWeddings}
                                    max={MAX_INVITEE_LIMIT}
                                    defaultValue={selectedWedding.inviteeLimit}
                                    onBlur={(event) => changeGuestCapacity(selectedWedding, "inviteeLimit", Number(event.target.value))}
                                />
                            </label>
                        </div>
                        <p className="admin-settings-note">
                            In use: {selectedWedding.guestCount ?? 'Unavailable'} guest entries · {selectedWedding.invitedCount ?? 'Unavailable'} people
                        </p>
                        <div className="admin-settings-controls">
                            <section className="admin-settings-group" aria-label="Payment">
                                <h3>Payment</h3>
                                <StatusBadge tone={selectedWedding.paymentStatus}>{paymentStatusLabels[selectedWedding.paymentStatus]}</StatusBadge>
                                <div className="admin-action-grid">
                                    {selectedWedding.paymentStatus === "paid" ? (
                                        <button type="button" onClick={() => markUnpaid(selectedWedding)}>Mark unpaid</button>
                                    ) : (
                                        <button type="button" data-settings-focus={settingsFocus === "payment" ? "" : undefined}
                                            onClick={() => markPaid(selectedWedding)}>
                                            {needsReview(selectedWedding) ? "Verify payment" : "Mark paid"}
                                        </button>
                                    )}
                                </div>
                            </section>
                            <section className="admin-settings-group" aria-label="Website">
                                <h3>Website</h3>
                                <StatusBadge tone={selectedWedding.websiteStatus}>{selectedWedding.websiteStatus === "published" ? "Live" : selectedWedding.websiteStatus === "suspended" ? "Suspended" : "Draft"}</StatusBadge>
                                <div className="admin-action-grid">
                                    {selectedWedding.websiteStatus === "draft" && (
                                        <button type="button" disabled={!readyToPublish(selectedWedding)}
                                            data-settings-focus={settingsFocus === "website" ? "" : undefined} onClick={() => publishWedding(selectedWedding)}>
                                            Publish
                                        </button>
                                    )}
                                    {selectedWedding.websiteStatus === "published" && (
                                        <>
                                            <button type="button" onClick={() => unpublishWedding(selectedWedding)}>Unpublish</button>
                                            <button type="button" onClick={() => suspendWedding(selectedWedding)}>Suspend</button>
                                        </>
                                    )}
                                    {selectedWedding.websiteStatus === "suspended" && (
                                        <button type="button" onClick={() => restoreWebsite(selectedWedding)}>Restore</button>
                                    )}
                                </div>
                                {!readyToPublish(selectedWedding) && selectedWedding.websiteStatus === "draft" && (
                                    <p className="admin-settings-note">Verify payment to publish.</p>
                                )}
                            </section>
                        </div>
                        <div className="admin-settings-footer">
                            <div className="admin-website-links">
                                <a href={"/" + selectedWedding.slug} target="_blank" rel="noreferrer">Open website</a>
                                <a href={"/admin/weddings/" + selectedWedding.id} target="_blank" rel="noreferrer">Edit wedding</a>
                                <a href={"/admin/weddings/" + selectedWedding.id + "?section=rsvp"}>View RSVPs</a>
                            </div>
                            <button className="admin-delete-action" type="button"
                                onClick={() => {
                                    setExpandedSlug(null);
                                    openDeleteWedding(selectedWedding);
                                }}>Delete wedding</button>
                        </div>
                        <p className="admin-settings-note">
                            {getThemeDisplayLabel(selectedWedding.themeKey)} · {selectedWedding.eventCount == null
                                ? "Event count unavailable" : selectedWedding.eventCount + (selectedWedding.eventCount === 1 ? " event" : " events")}
                        </p>
                    </div>
                </dialog>
            )}
            {weddingPendingDeletion && (
                <div className="admin-dialog-backdrop" role="presentation" onMouseDown={(event) => {
                    if (event.target === event.currentTarget) closeDeleteWedding();
                }}>
                    <section
                        className="admin-delete-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="admin-delete-wedding-title"
                    >
                        <h2 id="admin-delete-wedding-title">Delete {weddingPendingDeletion.displayName}?</h2>
                        <p>
                            This permanently deletes the wedding and its data. The couple’s account stays active.
                        </p>
                        <dl className="admin-delete-summary">
                            <div><dt>Events</dt><dd>{weddingPendingDeletion.eventCount ?? 0}</dd></div>
                            <div><dt>Families</dt><dd>{weddingPendingDeletion.guestCount ?? 0}</dd></div>
                            <div><dt>RSVP responses</dt><dd>{weddingPendingDeletion.responseCount ?? 0}</dd></div>
                        </dl>
                        <label className="admin-delete-confirmation">
                            <span>Type <strong>{weddingPendingDeletion.slug}</strong> to confirm</span>
                            <input
                                autoFocus
                                value={deleteConfirmation}
                                onChange={(event) => setDeleteConfirmation(event.target.value)}
                                disabled={isDeletingWedding}
                                autoComplete="off"
                            />
                        </label>
                        {deleteError && <p className="admin-delete-error" role="alert">{deleteError}</p>}
                        <div className="admin-dialog-actions">
                            <button type="button" onClick={closeDeleteWedding} disabled={isDeletingWedding}>Cancel</button>
                            <button
                                className="admin-danger-button"
                                type="button"
                                disabled={isDeletingWedding || deleteConfirmation.trim() !== weddingPendingDeletion.slug}
                                onClick={() => void confirmDeleteWedding()}
                            >
                                {isDeletingWedding ? 'Deleting...' : 'Delete permanently'}
                            </button>
                        </div>
                    </section>
                </div>
            )}
        </main>
    );
}


function StatusBadge({
    children,
    tone,
}: {
    children: string;
    tone: 'plan' | PaymentFilter | WebsiteStatus;
}) {
    return <span className={`admin-status-badge ${tone}`}>{children}</span>;
}
