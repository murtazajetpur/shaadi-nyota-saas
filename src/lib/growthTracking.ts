import { catalogueDemo, catalogueDemos, cleanPublicPath, guidePage, homeMetadata, siteOrigin } from './publicGrowthPages';
import growthCampaigns from '../data/growthCampaigns.json';

export type GrowthCategory = 'home' | 'guide' | 'demo';
type PublicEvent = 'marketing_visit' | 'demo_open' | 'demo_reveal' | 'use_style' | 'create_click' | 'plan_select' | 'support_click';
type PrivateEvent = 'signup_start' | 'signup_complete' | 'draft_saved' | 'checkout_start';
type Dimensions = { style?: string; plan?: string; placement?: string };
const consentKey = 'sn-growth-consent';
const journeyKey = 'sn-growth-journey';
const lifetime = 7 * 86400000;
const production = import.meta.env.PROD && import.meta.env.VITE_GROWTH_PRODUCTION === 'true';
const tagId = import.meta.env.VITE_GA4_MEASUREMENT_ID;
const gaReady = production && import.meta.env.VITE_GA4_MANUAL_EVENTS_READY === 'true' && tagId === 'G-9HDEC69BWC';
const consentDate = () => Date.now();
type Consent = 'granted' | 'denied' | null;
type Evidence = { source: string; medium?: string; campaign?: string; content?: string };
type Journey = { id: string; expiry: number; first: Evidence; latest?: Evidence; session?: string; seenAt?: number };
const disableTag = 'ga-disable-G-9HDEC69BWC';
type GoogleWindow = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; 'ga-disable-G-9HDEC69BWC'?: boolean };

function read<T>(key: string): T | null {
  try { return JSON.parse(window.localStorage.getItem(key) ?? 'null') as T | null; }
  catch { return null; }
}
function write(key: string, value: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* No persistence is required for the website. */ }
}
export function readGrowthConsent(): Consent {
  return read<Consent>(consentKey);
}
export function clearGrowthJourney() {
  try { window.localStorage.removeItem(journeyKey); } catch { /* Optional storage. */ }
}
export function syncGrowthConsent() {
  const browser = window as GoogleWindow;
  if (readGrowthConsent() !== 'granted') {
    clearGrowthJourney();
    browser[disableTag] = true;
    browser.gtag?.('consent', 'update', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    for (const part of document.cookie.split(';')) {
      const key = part.split('=')[0].trim();
      if (/^_ga(?:_[A-Z0-9]+)?$/.test(key)) {
        document.cookie = key + '=; Max-Age=0; path=/; SameSite=Lax';
        document.cookie = key + '=; Max-Age=0; path=/; domain=shaadinyota.com; SameSite=Lax';
      }
    }
  } else if (browser[disableTag]) {
    browser[disableTag] = false;
    browser.gtag?.('consent', 'update', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  }
}
export function setGrowthConsent(value: Exclude<Consent, null>) {
  write(consentKey, value);
  syncGrowthConsent();
}

const { sources, sourceAliases, contentCodes } = growthCampaigns;
const media = ['organic_social', 'organic', 'referral', 'ai', 'ai_search', 'social'];
const defaultMedium: Record<string, string> = { instagram: 'organic_social', chatgpt: 'ai', claude: 'ai', google: 'organic' };
function normalizedCampaignSource(value: unknown) {
  if (typeof value !== 'string') return '';
  const source = value.trim().toLowerCase();
  const normalized = Object.hasOwn(sourceAliases, source) ? sourceAliases[source as keyof typeof sourceAliases] : source;
  return sources.includes(normalized) ? normalized : '';
}

function safeEvidence(evidence?: Evidence): Evidence | undefined {
  if (!evidence) return undefined;
  const source = normalizedCampaignSource(evidence.source);
  if (!source) return undefined;
  return {
    source,
    medium: media.includes(evidence.medium ?? '') ? evidence.medium : undefined,
    campaign: evidence.campaign === 'sn30' ? evidence.campaign : undefined,
    content: contentCodes.includes(evidence.content ?? '') ? evidence.content : undefined,
  };
}
function referrerEvidence(referrer: string): { source: string; canonical: string; medium?: string } | null {
  let host: string;
  let path: string;
  try {
    const url = new URL(referrer);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    host = url.hostname.toLowerCase();
    path = url.pathname;
  } catch { return null; }
  if (host === 'shaadinyota.com' || host === 'www.shaadinyota.com') return null;
  if (host === 'chatgpt.com' || host === 'chat.openai.com') return { source: 'chatgpt', canonical: 'https://chatgpt.com/' };
  if (host === 'claude.ai' || host === 'www.claude.ai') return { source: 'claude', canonical: 'https://claude.ai/' };
  if (['instagram.com', 'www.instagram.com', 'l.instagram.com'].includes(host)) return { source: 'instagram', canonical: 'https://www.instagram.com/' };
  if (/^(www\.)?google\.(com|co\.in|in|co\.uk|de|ae|fr|ca|com\.au)$/.test(host)) {
    return { source: 'google', canonical: 'https://www.google.com/', medium: path === '/search' ? 'organic' : 'referral' };
  }
  return null;
}

function readJourney(): Journey | null {
  if (readGrowthConsent() !== 'granted') return null;
  const saved = read<Journey>(journeyKey);
  if (!saved || saved.expiry <= consentDate()) return null;
  const first = safeEvidence(saved.first);
  if (!first) return null;
  return { ...saved, first, latest: safeEvidence(saved.latest) };
}
function markSession(journey: Journey) {
  const now = consentDate();
  if (!journey.session || now - (journey.seenAt ?? 0) > 30 * 60000) journey.session = crypto.randomUUID();
  journey.seenAt = now;
  write(journeyKey, journey);
  return journey.session;
}
function captureJourney() {
  const query = new URLSearchParams(location.search);
  const source = normalizedCampaignSource(query.get('utm_source') ?? '');
  const medium = query.get('utm_medium')?.toLowerCase() ?? '';
  const code = query.get('utm_content')?.toLowerCase() ?? '';
  const tagged = Boolean(source && source !== 'direct');
  const signal = referrerEvidence(document.referrer);
  const entry: Evidence = tagged ? {
    source,
    medium: media.includes(medium) ? medium : defaultMedium[source] ?? 'referral',
    campaign: query.get('utm_campaign') === 'sn30' ? 'sn30' : undefined,
    content: contentCodes.includes(code) ? code : undefined,
  } : signal ? { source: signal.source, medium: signal.medium ?? 'referral' } : { source: 'direct' };
  const saved = readJourney();
  const journey: Journey = saved ?? { id: crypto.randomUUID(), expiry: consentDate() + lifetime, first: entry };
  if (entry.source !== 'direct') journey.latest = entry;
  write(journeyKey, journey);
  return journey;
}

function firstParty(data: object, token?: string) {
  if (!production) return Promise.resolve();
  return fetch('/api/growth-event', {
    method: 'POST', keepalive: true,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
  }).then(() => undefined).catch(() => undefined);
}

let currentPage: { category: GrowthCategory; path: string; title: string } | undefined;
let gaInitialized = false;
let gaScriptLoaded = false;
let measured = false;
let acquired = false;
export function canSendGrowthGa() {
  return gaReady && location.origin === siteOrigin && readGrowthConsent() === 'granted' && Boolean(currentPage && cleanPublicPath(location.pathname) === currentPage.path);
}

export function demoNavigationBudgetMs() {
  return gaScriptLoaded ? 350 : 1200;
}

function gaEvent(event: string, dimensions: Dimensions = {}, onTagProcessed?: () => void) {
  if (!canSendGrowthGa() || !currentPage) return;
  const browser = window as GoogleWindow;
  const tag = tagId as string;
  const signal = readJourney()?.latest;
  const safeContext = {
    page_location: siteOrigin + currentPage.path,
    page_title: currentPage.title,
    page_referrer: referrerEvidence(document.referrer)?.canonical ?? siteOrigin + '/',
    campaign_source: signal?.source ?? '(direct)',
    campaign_medium: signal?.medium ?? '(none)',
    campaign_name: signal?.campaign ?? '(not set)',
    campaign_content: signal?.content ?? '(not set)',
  };
  if (!gaInitialized) {
    gaInitialized = true;
    const dataLayer = browser.dataLayer ??= [];
    // Google Tag's bootstrap pushes the arguments object onto its data layer.
    // eslint-disable-next-line prefer-rest-params
    browser.gtag = function () { dataLayer.push(arguments); };
    browser.gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    const settings = { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, ...safeContext };
    // The tag can emit during bootstrap, before it handles a destination config.
    browser.gtag('set', settings);
    browser.gtag('config', tag, settings);
    browser.gtag('js', new Date());
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + tag;
    script.referrerPolicy = 'no-referrer';
    script.onload = () => { gaScriptLoaded = true; };
    document.head.append(script);
  }
  const { plan, style, placement } = dimensions;
  browser.gtag?.('event', event, {
    ...safeContext, send_to: tag, page_category: currentPage.category,
    ...(plan === 'basic' || plan === 'rsvp' ? { plan } : {}),
    ...(style && Object.values(catalogueDemos).some(demo => demo.theme === style) ? { style } : {}),
    ...(placement && ['home', 'demo', 'guide', 'demo_reveal', 'demo_closing'].includes(placement) ? { placement } : {}),
    ...(signal?.campaign ? { safe_campaign: signal.campaign } : {}),
    ...(signal?.content ? { safe_content: signal.content } : {}),
    ...(signal?.source ? { safe_source: signal.source } : {}),
    ...(signal?.medium ? { safe_medium: signal.medium } : {}),
    ...(onTagProcessed ? { event_callback: onTagProcessed, event_timeout: demoNavigationBudgetMs() } : {}),
  });
}

export function activateGrowthPage(page: { category: GrowthCategory; path: string; title: string }, restored = false) {
  if (!production || location.origin !== siteOrigin || cleanPublicPath(location.pathname) !== page.path) return;
  const demo = catalogueDemo(page.path);
  const guide = guidePage(page.path);
  const allowed = page.path === '/' ? { category: 'home', title: homeMetadata.title }
    : guide ? { category: 'guide', title: guide.title }
    : demo ? { category: 'demo', title: demo.name + ' Demo | Shaadi Nyota' }
    : null;
  if (!allowed || allowed.category !== page.category) return;
  currentPage = { path: page.path, category: page.category, title: allowed.title };
  if (restored) measured = false;
  const consent = readGrowthConsent();
  if (consent === 'granted') {
    captureJourney();
    if (!acquired) {
      acquired = true;
      trackGrowth('marketing_visit');
      if (page.category === 'demo') trackGrowth('demo_open', { style: catalogueDemo(page.path)?.theme });
    }
    if (!measured) {
      measured = true;
      gaEvent('page_view');
    }
  }
}

export function trackGrowth(event: PublicEvent, dimensions: Dimensions = {}, onTagProcessed?: () => void) {
  if (!production || !currentPage || cleanPublicPath(location.pathname) !== currentPage.path) return;
  const journey = readJourney();
  if (!journey) return;
  void firstParty({ event, journey: journey.id, session: markSession(journey), first: journey.first, latest: journey.latest, category: currentPage.category, ...dimensions });
  if (event !== 'marketing_visit') gaEvent(event, dimensions, onTagProcessed);
}

export function recordGrowthMilestone(event: PrivateEvent, token?: string, wedding?: string, transaction?: string) {
  if (!production || location.origin !== siteOrigin) return Promise.resolve();
  const journey = readJourney();
  // Wedding events can be counted without attribution; never send private data to GA4.
  if (!journey && !wedding && event !== 'signup_complete') return Promise.resolve();
  return firstParty({ event, journey: journey?.id, session: journey ? markSession(journey) : undefined, wedding, transaction, consent: readGrowthConsent() }, token);
}
