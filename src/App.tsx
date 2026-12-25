import { lazy, Suspense, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { Clock3, Link2Off, ShieldAlert } from 'lucide-react';
import PaymentProgress from './components/PaymentProgress';
import './App.css';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './context/authContextState';
import {
  defaultWeddingSlug,
  getEventsForGuest,
  getGuestByInviteCode,
  getWeddingBySlug,
  hasRsvpAccess,
  isPersonalizedInvitePath,
  mockAdminWeddingsStorageKey,
  mockDashboardDraftStorageKey,
  type SampleWeddingData,
  type WeddingEvent,
  type WeddingGuest,
} from './data/sampleWeddingData';
import {
  buildWeddingShellFromRow,
  getOwnedWeddingForUser,
  type OwnedWeddingRow,
} from './lib/weddingOnboarding';
import {
  getSupabasePublicWeddingRouteStatus,
  loadSupabaseOpenInvitation,
  type PublicWeddingRouteStatus,
  type PublicOpenInvitation,
  loadSupabasePersonalizedInvite,
  loadSupabaseWeddingBundle,
  loadSupabaseWeddingBySlug,
} from './lib/supabaseWeddingData';
import { createAuthenticatedDataClient, isSupabaseConfigured } from './lib/supabaseClient';

import './components/Admin.css';
import './components/AuthPage.css';
import './components/WhatsAppPilot.css';
import './components/CreateWeddingPage.css';
import './components/WeddingMediaLibrary.css';
import './components/OpenInvitationsPanel.css';
import './components/Dashboard.css';
import './components/Workspace.css';

const Admin = lazy(() => import('./components/Admin'));
const WhatsAppPilotPage = lazy(() => import('./components/WhatsAppPilotPage'));
const AuthPage = lazy(() => import('./components/AuthPage'));
const PasswordRecoveryPage = lazy(() => import('./components/PasswordRecoveryPage'));
const CreateWeddingPage = lazy(() => import('./components/CreateWeddingPage'));
const PaddleCheckoutPage = lazy(() => import('./components/PaddleCheckoutPage'));
const Dashboard = lazy(() => import('./components/Dashboard'));
const InviteExperience = lazy(() => import('./components/InviteExperience'));
const MarketingHome = lazy(() => import('./components/MarketingHome'));
const MarketingEnvelopePreview = lazy(() => import('./components/MarketingEnvelopePreview'));
const WeddingDesignPreviews = lazy(() => import('./components/WeddingDesignPreviews'));

const templateDemoRoutes: Record<string, { slug: string; inviteCode: string; title: string; sampleSlug?: string }> = {
  'classic-envelope': {
    slug: 'mahesh-neha',
    inviteCode: 'lvpehh',
    title: 'Classic Envelope Demo',
  },
  'scroll-opening': {
    slug: 'sahil-ruhana',
    inviteCode: '0gcbvj',
    title: 'Scroll Opening Demo',
  },
  'palace-door-opening': {
    slug: 'palace-door-demo',
    inviteCode: 'demo-palace-guest',
    sampleSlug: 'ali-sara',
    title: 'Palace Door Opening Demo',
  },
};

type PublicInviteStatusType = 'not-found' | 'not-live' | 'unavailable';

function NotFound({
  title = 'Invitation link not found',
  message = 'This link may be incorrect or incomplete. Please check the link shared with you.',
  statusType = 'not-found',
}: {
  title?: string;
  message?: string;
  statusType?: PublicInviteStatusType;
}) {
  useNoindexPage(title);
  const StatusIcon = statusType === 'not-live'
    ? Clock3
    : statusType === 'unavailable'
      ? ShieldAlert
      : Link2Off;

  return (
    <>
      <div className="desktop-bg-blur" />
      <div className="desktop-vignette" />
      <div className="app-container">
        <div className="phone-canvas">
          <section className={`section-wrapper not-found-section status-${statusType}`}>
            <span className="invite-status-brand">Shaadi Nyota</span>
            <span className="invite-status-icon" aria-hidden="true">
              <StatusIcon size={28} strokeWidth={1.8} />
            </span>
            <h1>{title}</h1>
            <p>{message}</p>
            {statusType === 'not-found' && (
              <a className="invite-status-link" href="/">Visit Shaadi Nyota</a>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function useNoindexPage(title: string) {
  useEffect(() => {
    document.title = `${title} | Shaadi Nyota`;
    const existingRobotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const previousRobotsContent = existingRobotsMeta?.getAttribute('content') ?? null;
    const robotsMeta = existingRobotsMeta ?? document.createElement('meta');
    robotsMeta.setAttribute('name', 'robots');
    robotsMeta.setAttribute('content', 'noindex,nofollow');
    if (!existingRobotsMeta) document.head.appendChild(robotsMeta);

    return () => {
      if (existingRobotsMeta) {
        if (previousRobotsContent) {
          existingRobotsMeta.setAttribute('content', previousRobotsContent);
        } else {
          existingRobotsMeta.removeAttribute('content');
        }
      } else {
        robotsMeta.remove();
      }
    };
  }, [title]);
}

function RedirectToLogin() {
  useEffect(() => {
    window.location.href = '/login';
  }, []);

  return (
    <AccessMessage
      title="Login required"
      message="Redirecting you to login..."
    />
  );
}

function TemplateDemoRoute({ demoKey }: { demoKey?: string }) {
  const demo = demoKey ? templateDemoRoutes[demoKey] : undefined;
  const [isLoadingInvite, setIsLoadingInvite] = useState(Boolean(demo && !demo.sampleSlug && isSupabaseConfigured));
  const [supabaseData, setSupabaseData] = useState<{
    data: SampleWeddingData;
    weddingId?: string;
    guest?: WeddingGuest;
    visibleEvents?: WeddingEvent[];
  } | null>(null);
  const [supabaseError, setSupabaseError] = useState('');

  useNoindexPage(demo?.title ?? 'Template Demo');

  useEffect(() => {
    if (!demo) return;

    const preventContextMenu = (event: MouseEvent) => event.preventDefault();
    const preventDragStart = (event: DragEvent) => {
      if ((event.target as HTMLElement | null)?.tagName === 'IMG') {
        event.preventDefault();
      }
    };

    document.addEventListener('contextmenu', preventContextMenu);
    document.addEventListener('dragstart', preventDragStart);
    return () => {
      document.removeEventListener('contextmenu', preventContextMenu);
      document.removeEventListener('dragstart', preventDragStart);
    };
  }, [demo]);

  useEffect(() => {
    let mounted = true;

    const loadInvite = async () => {
      if (!demo || demo.sampleSlug || !isSupabaseConfigured) {
        setIsLoadingInvite(false);
        return;
      }

      setIsLoadingInvite(true);
      const result = await loadSupabasePersonalizedInvite(demo.slug, demo.inviteCode);
      if (!mounted) return;

      if (result.error) {
        console.error('Template demo load failed:', result.error);
        setSupabaseError(result.error);
        setSupabaseData(null);
      } else if (result.wedding) {
        setSupabaseError('');
        setSupabaseData({
          data: result.wedding,
          weddingId: result.weddingId,
          guest: result.guest,
          visibleEvents: result.visibleEvents,
        });
      } else {
        setSupabaseError('Template demo not found.');
        setSupabaseData(null);
      }

      setIsLoadingInvite(false);
    };

    void loadInvite();

    return () => {
      mounted = false;
    };
  }, [demo]);

  if (!demo) {
    return (
      <NotFound
        title="Template preview not found"
        message="Please choose one of the available Shaadi Nyota template previews."
      />
    );
  }

  if (isLoadingInvite) {
    return <AccessMessage title="Loading template demo" message="Please wait while we load this protected preview." />;
  }

  const sample = demo.sampleSlug ? getWeddingBySlug(demo.sampleSlug) : undefined;
  // The Palace Door catalogue demo uses the bundled example, with a separate
  // slug and guest identity. It never reads or writes a customer wedding.
  const sampleGuest: WeddingGuest | undefined = sample && {
    id: demo.inviteCode,
    guestName: 'Example family',
    phone: '',
    category: 'Demo',
    inviteCode: demo.inviteCode,
    invitedCount: 4,
    invitedEventIds: sample.events.map((event) => event.id),
    invitedEventCounts: Object.fromEntries(sample.events.map((event) => [event.id, 4])),
  };
  const sampleData = sample && sampleGuest ? {
    ...sample,
    wedding: { ...sample.wedding, slug: demo.slug, pageTitle: demo.title },
    rsvp: { ...sample.rsvp, guests: [sampleGuest] },
  } : undefined;
  const fallbackData = !isSupabaseConfigured ? getWeddingBySlug(demo.slug) : undefined;
  const data = sampleData ?? supabaseData?.data ?? fallbackData;
  const guest = sampleGuest ?? supabaseData?.guest ?? (data ? getGuestByInviteCode(data, demo.inviteCode) : undefined);
  const visibleEvents = supabaseData?.visibleEvents ?? (data && guest ? getEventsForGuest(data, guest) : undefined);

  if (!data) {
    return (
      <NotFound
        title="Template demo unavailable"
        message={supabaseError || 'This template preview could not be loaded. Please try again later.'}
      />
    );
  }

  if (data.wedding.status === 'suspended') {
    return (
      <NotFound
        title="Template demo unavailable"
        message="This template preview is currently unavailable."
      />
    );
  }

  if (!guest) {
    return (
      <NotFound
        title="Template invite not found"
        message="This protected template preview requires its demo invite record."
      />
    );
  }

  return (
    <InviteExperience
      data={data}
      weddingId={supabaseData?.weddingId}
      guest={guest}
      visibleEvents={visibleEvents}
      personalizedInviteMode
      demoPreviewMode
    />
  );
}

function AccessMessage({
  title,
  message,
  action,
  showPaymentProgress = false,
}: {
  title: string;
  message: string;
  action?: ReactNode;
  showPaymentProgress?: boolean;
}) {
  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="auth-eyebrow">Shaadi Nyota</p>
        <h1>{title}</h1>
        {showPaymentProgress ? <PaymentProgress className="auth-copy">{message}</PaymentProgress>
          : <p className="auth-copy">{message}</p>}
        {action}
      </section>
    </main>
  );
}

const dashboardLoadTimeoutMs = 10000;

class DashboardLoadTimeoutError extends Error {
  constructor(stage: string) {
    super(`${stage} is taking too long. Supabase did not respond after two attempts.`);
    this.name = 'DashboardLoadTimeoutError';
  }
}

const runDashboardLoadRequest = async <T,>(
  stage: string,
  request: (signal: AbortSignal) => Promise<T>
): Promise<T> => {
  let lastError: unknown;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    let timeoutId = 0;

    try {
      return await Promise.race([
        request(controller.signal),
        new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(() => {
            controller.abort();
            reject(new DashboardLoadTimeoutError(stage));
          }, dashboardLoadTimeoutMs);
        }),
      ]);
    } catch (error) {
      lastError = error;
      if (attempt === 1) throw error;
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  throw lastError;
};

function DashboardRoute() {
  const { user, session, loading, isConfigured } = useAuth();
  const userId = user?.id;
  const hasAccessToken = Boolean(session?.access_token);
  const getAccessToken = useEffectEvent(() => session?.access_token ?? '');
  const [ownedWedding, setOwnedWedding] = useState<OwnedWeddingRow | null>(null);
  const [dashboardWedding, setDashboardWedding] = useState<SampleWeddingData | null>(null);
  const [isCheckingWedding, setIsCheckingWedding] = useState(false);
  const [weddingError, setWeddingError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (!isConfigured || loading || !userId || !hasAccessToken) return;
    const accessToken = getAccessToken();

    let cancelled = false;
    const loadDashboardWedding = async () => {
      setIsCheckingWedding(true);
      setWeddingError('');
      const dataClient = createAuthenticatedDataClient(accessToken);

      try {
        const { wedding, error } = await runDashboardLoadRequest(
          'Checking your wedding account',
          (signal) => getOwnedWeddingForUser(userId, { signal, client: dataClient ?? undefined })
        );
        if (cancelled) return;

        setOwnedWedding(wedding);
        if (error || !wedding) {
          setWeddingError(error ?? '');
          setDashboardWedding(null);
          return;
        }

        const bundle = await runDashboardLoadRequest(
          'Loading your wedding details',
          (signal) => loadSupabaseWeddingBundle(wedding.id, {
            includeGuests: true,
            signal,
            client: dataClient ?? undefined,
          })
        );
        if (cancelled) return;

        setDashboardWedding(bundle.wedding ?? buildWeddingShellFromRow(wedding));
        setWeddingError(bundle.error ?? '');
      } catch (error) {
        if (cancelled) return;
        setOwnedWedding(null);
        setDashboardWedding(null);
        setWeddingError(error instanceof Error
          ? error.message
          : 'Could not load your wedding workspace. Please refresh and try again.');
      } finally {
        if (!cancelled) setIsCheckingWedding(false);
      }
    };

    void loadDashboardWedding();
    return () => {
      cancelled = true;
    };
  }, [hasAccessToken, isConfigured, loadAttempt, loading, userId]);
  if (!isConfigured) {
    return <Dashboard authNotice="Supabase env vars are missing, so the dashboard is running with development fallback data." />;
  }

  if (loading || isCheckingWedding) {
    return <AccessMessage title="Checking wedding" message="Please wait while we load your wedding workspace." />;
  }

  if (!user) {
    return <RedirectToLogin />;
  }

  if (weddingError) {
    return (
      <AccessMessage
        title="Unable to load wedding"
        message={weddingError}
        action={(
          <button className="auth-link-button" type="button" onClick={() => setLoadAttempt((current) => current + 1)}>
            Try again
          </button>
        )}
      />
    );
  }

  if (!ownedWedding) {
    return (
      <AccessMessage
        title="Create your wedding"
        message="You do not have a wedding workspace yet. Create one to start setting up your Shaadi Nyota invite."
        action={<a className="auth-link-button" href="/create-wedding">Create your wedding</a>}
      />
    );
  }

  return <Dashboard initialWedding={dashboardWedding ?? buildWeddingShellFromRow(ownedWedding)} supabaseWeddingId={ownedWedding.id} />;
}

function AdminWeddingDetailRoute({ weddingId }: { weddingId: string }) {
  const [wedding, setWedding] = useState<SampleWeddingData | null>(null);
  const [isLoadingWedding, setIsLoadingWedding] = useState(true);
  const [weddingError, setWeddingError] = useState('');

  useEffect(() => {
    let mounted = true;

    const loadWedding = async () => {
      setIsLoadingWedding(true);
      const result = await loadSupabaseWeddingBundle(weddingId, { includeGuests: true });
      if (!mounted) return;

      if (result.error || !result.wedding) {
        console.warn('Could not load admin wedding detail', result.error);
        setWedding(null);
        setWeddingError(result.error || 'Wedding not found.');
      } else {
        setWedding(result.wedding);
        setWeddingError('');
      }
      setIsLoadingWedding(false);
    };

    void loadWedding();

    return () => {
      mounted = false;
    };
  }, [weddingId]);

  if (isLoadingWedding) {
    return <AccessMessage title="Loading wedding" message="Please wait while we load this wedding for admin editing." />;
  }

  if (weddingError || !wedding) {
    return (
      <AccessMessage
        title="Wedding not found"
        message={weddingError ? 'Could not load this wedding. Check the wedding ID and admin RLS policies.' : 'Wedding not found.'}
        action={<a className="auth-link-button" href="/admin">Back to Admin</a>}
      />
    );
  }

  return (
    <Dashboard
      mode="admin"
      title="Admin View"
      authNotice="You are editing this wedding as an admin."
      initialWedding={wedding}
      supabaseWeddingId={weddingId}
    />
  );
}

function PublicInviteRoute({
  slug,
  inviteCode,
  openInviteCode,
  isPersonalizedInvite,
}: {
  slug: string;
  inviteCode?: string;
  openInviteCode?: string;
  isPersonalizedInvite: boolean;
}) {
  const [isLoadingInvite, setIsLoadingInvite] = useState(isSupabaseConfigured);
  const [supabaseData, setSupabaseData] = useState<{
    data: SampleWeddingData;
    weddingId?: string;
    guest?: WeddingGuest;
    visibleEvents?: WeddingEvent[];
    openInvitation?: PublicOpenInvitation;
  } | null>(null);
  const [supabaseError, setSupabaseError] = useState('');
  const [routeStatus, setRouteStatus] = useState<PublicWeddingRouteStatus>('unknown');

  let draftWedding: SampleWeddingData | undefined;
  let adminWeddings: SampleWeddingData[] = [];
  if (!isSupabaseConfigured) {
    try {
      const savedDraft = window.localStorage.getItem(mockDashboardDraftStorageKey);
      draftWedding = savedDraft ? JSON.parse(savedDraft) as SampleWeddingData : undefined;
    } catch {
      // Restricted storage must not prevent an invitation from opening.
    }
    try {
      const savedAdminWeddings = window.localStorage.getItem(mockAdminWeddingsStorageKey);
      const parsed: unknown = savedAdminWeddings ? JSON.parse(savedAdminWeddings) : [];
      if (Array.isArray(parsed)) adminWeddings = parsed as SampleWeddingData[];
    } catch {
      // The bundled sample remains available.
    }
  }

  useEffect(() => {
    let mounted = true;

    const loadInvite = async () => {
      if (!isSupabaseConfigured) {
        setIsLoadingInvite(false);
        return;
      }

      setIsLoadingInvite(true);
      setSupabaseError('');

      try {
        const availability = await getSupabasePublicWeddingRouteStatus(slug);
        if (!mounted) return;

        if (availability.error) {
          console.error('Public wedding route status check failed:', availability.error);
        }

        setRouteStatus(availability.status);
        if (availability.status === 'not_found' || availability.status === 'not_live') {
          setSupabaseData(null);
          return;
        }

        const result = openInviteCode
          ? await loadSupabaseOpenInvitation(slug, openInviteCode)
          : isPersonalizedInvite && inviteCode
            ? await loadSupabasePersonalizedInvite(slug, inviteCode)
            : await loadSupabaseWeddingBySlug(slug, { includeGuests: false });

        if (!mounted) return;
        if (result.error) console.error('Public invite load failed:', result.error);
        setSupabaseError(result.error || (!result.wedding ? availability.error : ''));

        if (result.wedding) {
          const personalizedResult = result as {
            guest?: WeddingGuest;
            visibleEvents?: WeddingEvent[];
            openInvitation?: PublicOpenInvitation;
          };
          setSupabaseData({
            data: result.wedding,
            weddingId: result.weddingId,
            guest: personalizedResult.guest,
            visibleEvents: personalizedResult.visibleEvents,
            openInvitation: personalizedResult.openInvitation,
          });
        } else {
          setSupabaseData(null);
        }
      } catch {
        if (!mounted) return;
        setSupabaseData(null);
        setSupabaseError('Could not load invitation. Please try again.');
      } finally {
        if (mounted) setIsLoadingInvite(false);
      }
    };

    void loadInvite();

    return () => {
      mounted = false;
    };
  }, [inviteCode, isPersonalizedInvite, openInviteCode, slug]);

  const sampleWedding = getWeddingBySlug(slug);
  const baseData = draftWedding?.wedding.slug === slug ? draftWedding : sampleWedding;
  const adminWedding = adminWeddings.find((wedding) => wedding.wedding.slug === slug);
  const adminFieldSource = adminWedding ?? sampleWedding;
  const fallbackData = baseData && adminFieldSource
    ? {
      ...baseData,
      wedding: {
        ...baseData.wedding,
        packageType: adminFieldSource.wedding.packageType,
        status: adminFieldSource.wedding.status,
        paymentStatus: adminFieldSource.wedding.paymentStatus ?? baseData.wedding.paymentStatus,
      },
    }
    : baseData;

  // Never let local sample/draft data bypass Supabase publication/payment checks
  // when this deployment is connected to a backend.
  const data = supabaseData?.data ?? (!isSupabaseConfigured ? fallbackData : undefined);
  const guest = supabaseData?.guest ?? (data && inviteCode ? getGuestByInviteCode(data, inviteCode) : undefined);
  const visibleEvents = supabaseData?.visibleEvents ?? (data && guest ? getEventsForGuest(data, guest) : undefined);

  useEffect(() => {
    if (data) {
      document.title = data.wedding.pageTitle;
    }
  }, [data]);

  if (isLoadingInvite) {
    return <AccessMessage title="Loading invitation" message="Please wait while we load this wedding website." />;
  }

  if (routeStatus === 'not_live') {
    return (
      <NotFound
        statusType="not-live"
        title="This wedding website is not live yet"
        message="The couple is still preparing this invitation. Please try again later or ask the sender for an updated link."
      />
    );
  }

  if (routeStatus === 'not_found') {
    return (
      <NotFound
        title="Invitation link not found"
        message="This wedding link does not match an invitation. Please check the address shared with you."
      />
    );
  }

  if (openInviteCode && !isSupabaseConfigured) {
    return (
      <NotFound
        statusType="unavailable"
        title="Group invitation unavailable"
        message="Please try the group invitation link again later."
      />
    );
  }

  if (supabaseError && !data && !openInviteCode) {
    return (
      <NotFound
        statusType="unavailable"
        title="Unable to load invitation"
        message="We could not load this invitation right now. Please try again shortly."
      />
    );
  }

  if (!data) {
    if (openInviteCode) {
      return (
        <NotFound
          title="Group invitation unavailable"
          message={supabaseError || 'This group invitation link is invalid, paused, expired, or no longer available.'}
        />
      );
    }

    if (isPersonalizedInvite && routeStatus === 'live') {
      return (
        <NotFound
          title="Personalized invitation not found"
          message="This guest invitation link is invalid or no longer available. Please ask the sender for the correct link."
        />
      );
    }

    return <NotFound />;
  }

  if (data.wedding.status === 'suspended') {
    return (
      <NotFound
        statusType="unavailable"
        title="Wedding website unavailable"
        message="This wedding website is currently unavailable. Please contact the couple if you need help."
      />
    );
  }

  if (data.wedding.status !== 'published') {
    return (
      <NotFound
        statusType="not-live"
        title="This wedding website is not live yet"
        message="The couple is still preparing this invitation. Please try again later."
      />
    );
  }

  if (data.wedding.paymentStatus !== 'paid') {
    return (
      <NotFound
        statusType="not-live"
        title="This wedding website is not live yet"
        message="The couple is still preparing this invitation. Please try again later."
      />
    );
  }

  if (isPersonalizedInvite && !guest) {
    return (
      <NotFound
        title="Invitation link not found"
        message="Please check your personalized invitation link and try again."
      />
    );
  }

  return (
    <InviteExperience
      data={data}
      weddingId={supabaseData?.weddingId}
      guest={guest}
      visibleEvents={visibleEvents}
      personalizedInviteMode={Boolean(guest)}
      requirePersonalizedInvite={hasRsvpAccess(data) && !isPersonalizedInvite && !openInviteCode}
      openInvitation={supabaseData?.openInvitation}
    />
  );
}

function AppRoutes() {
  const { user, session, profile, loading, profileLoading, profileError, isConfigured, signOut, refreshProfile } = useAuth();
  const pathParts = window.location.pathname.split('/').filter(Boolean);
  const firstSegment = pathParts[0];
  const secondSegment = pathParts[1];
  const isDashboard = firstSegment === 'dashboard';
  const isAdmin = firstSegment === 'admin';
  const isLogin = firstSegment === 'login';
  const isSignup = firstSegment === 'signup';
  const isForgotPassword = firstSegment === 'forgot-password';
  const isResetPassword = firstSegment === 'reset-password';
  const isCreateWedding = firstSegment === 'create-wedding';
  const isTemplateDemo = firstSegment === 'templates';
  const isMarketingEnvelopePreview = firstSegment === 'marketing-envelope-preview';
  const isMarketingHome = !firstSegment;
  const isPersonalizedInvite = isPersonalizedInvitePath(window.location.pathname);
  const isOpenInvitation = secondSegment === 'open' && Boolean(pathParts[2]);
  const slug = firstSegment ?? defaultWeddingSlug;
  const inviteCode = isPersonalizedInvite ? pathParts[2] : undefined;
  const openInviteCode = isOpenInvitation ? pathParts[2] : undefined;

  if (isMarketingHome) {
    return <MarketingHome />;
  }

  if (isMarketingEnvelopePreview) {
    return <MarketingEnvelopePreview />;
  }

  if (isLogin) {
    return <AuthPage mode="login" />;
  }

  if (isSignup) {
    return <AuthPage mode="signup" />;
  }

  if (isForgotPassword) {
    return <PasswordRecoveryPage mode="request" />;
  }

  if (isResetPassword) {
    return <PasswordRecoveryPage mode="reset" />;
  }

  if (isCreateWedding) {
    return <CreateWeddingPage />;
  }

  if (firstSegment === 'checkout' && pathParts.length === 1) {
    return (
      <Suspense fallback={<AccessMessage title="Secure checkout" message="Loading checkout…" showPaymentProgress />}>
        <PaddleCheckoutPage />
      </Suspense>
    );
  }

  if (isTemplateDemo) {
    return <TemplateDemoRoute demoKey={secondSegment} />;
  }

  if (firstSegment === 'mahesh-neha' && secondSegment === 'preview') {
    return <WeddingDesignPreviews variationId={pathParts[2]} />;
  }

  if (isDashboard) {
    return <DashboardRoute key={user?.id} />;
  }

  if (isAdmin) {
    if (!isConfigured) {
      return <Admin authNotice="Supabase env vars are missing, so admin is running with development fallback data." />;
    }
    if (loading || profileLoading) {
      return <AccessMessage title="Checking admin access" message="Please wait while we verify your account." />;
    }
    if (!user) {
      return <RedirectToLogin />;
    }
    if (profileError) {
      return (
        <AccessMessage
          title="Unable to verify admin access"
          message={`Could not read your profile: ${profileError}`}
          action={<button className="auth-link-button" type="button" onClick={() => {
            void refreshProfile();
          }}>Retry Profile Check</button>}
        />
      );
    }
    if (!profile) {
      return (
        <AccessMessage
          title="Profile not ready"
          message="Your profile row was not found yet. If you just signed up, wait a moment and retry. The profiles table must also allow users to read their own profile."
          action={<button className="auth-link-button" type="button" onClick={() => {
            void refreshProfile();
          }}>Retry Profile Check</button>}
        />
      );
    }
    if (profile?.role !== 'admin') {
      return (
        <AccessMessage
          title="Access denied"
          message="Your account does not have admin access."
          action={<button className="auth-link-button" type="button" onClick={async () => {
            await signOut();
            window.location.href = '/login';
          }}>Sign Out</button>}
        />
      );
    }
    if (secondSegment === 'whatsapp-pilot' && session?.access_token) {
      return <WhatsAppPilotPage key={user.id} accessToken={session.access_token} />;
    }
    if (secondSegment === 'weddings') {
      const weddingId = pathParts[2];
      if (!weddingId) {
        return (
          <AccessMessage
            title="Wedding not found"
            message="Please choose a wedding from the admin panel."
            action={<a className="auth-link-button" href="/admin">Back to Admin</a>}
          />
        );
      }
      return <AdminWeddingDetailRoute key={user.id + ':' + weddingId} weddingId={weddingId} />;
    }
    return <Admin key={user.id} />;
  }

  return (
    <PublicInviteRoute
      slug={slug}
      inviteCode={inviteCode}
      openInviteCode={openInviteCode}
      isPersonalizedInvite={isPersonalizedInvite}
    />
  );
}

function App() {
  return (
    <AuthProvider>
      <Suspense fallback={<AccessMessage title="Loading..." message="Please wait while the page loads." />}>
        <AppRoutes />
      </Suspense>
    </AuthProvider>
  );
}

export default App;
