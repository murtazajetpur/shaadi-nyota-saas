import { formatRegionalPrice, usePaddleMarket } from '../lib/paddleMarket';
import MarketPriceStatus from './MarketPriceStatus';
import { recordGrowthMilestone } from '../lib/growthTracking';
import { catalogueDemos } from '../lib/publicGrowthPages';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import './CreateWeddingPage.css';
import { readSetupPlan, rememberSetupPlan, readSetupTheme, rememberSetupTheme, setupQuery, validSetupPlan, validSetupTheme, type SetupTheme } from '../lib/setupPlan';
import { templatePresets } from '../data/templatePresets';
import { useAuth } from '../context/authContextState';
import {
  getPackageDisplayLabel,
  type PackageType,
} from '../data/sampleWeddingData';
import { activePackageOptions } from '../data/paymentConfig';
import {
  createSlugFromNames,
  createWeddingShell,
  defaultThemeKey,
  getOwnedWeddingForUser,
  validateWeddingSlug,
} from '../lib/weddingOnboarding';

export default function CreateWeddingPage() {
  const pricing = usePaddleMarket();
  const quote = pricing.quote;
  const { user, session, loading, isConfigured } = useAuth();
  const searchParams = new URLSearchParams(window.location.search);
  const explicitPlan = validSetupPlan(searchParams.get('plan')) ?? readSetupPlan() ?? validSetupPlan(user?.user_metadata?.setup_plan);
  const initialPackageType = explicitPlan ?? 'basic';
  const initialTheme = validSetupTheme(searchParams.get('theme')) ?? readSetupTheme() ?? validSetupTheme(user?.user_metadata?.setup_theme) ?? defaultThemeKey;
  const [brideName, setBrideName] = useState('');
  const [groomName, setGroomName] = useState('');
  const [customDisplayName, setDisplayName] = useState('');
  const [customSlug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [displayNameEdited, setDisplayNameEdited] = useState(false);
  const [selectedPackageType, setPackageType] = useState<PackageType | null>(null);
  const [selectedTheme, setSelectedTheme] = useState<SetupTheme | null>(null);
  const packageType = selectedPackageType ?? initialPackageType;
  const theme = selectedTheme ?? initialTheme;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCheckingWedding, setIsCheckingWedding] = useState(isConfigured);
  const [accountChecked, setAccountChecked] = useState(false);
  const [existingWedding, setExistingWedding] = useState(false);
  const [accountCheckAttempt, setAccountCheckAttempt] = useState(0);
  const [error, setError] = useState('');
  const submitInFlight = useRef(false);
  const userId = user?.id;
  const token = session?.access_token;

  useEffect(() => {
    if (userId && token) void recordGrowthMilestone('signup_complete', token);
  }, [userId, token]);

  const suggestedDisplayName = useMemo(() => {
    if (!brideName.trim() && !groomName.trim()) return '';
    return [brideName.trim(), groomName.trim()].filter(Boolean).join(' & ');
  }, [brideName, groomName]);
  const displayName = displayNameEdited ? customDisplayName : suggestedDisplayName;
  const slug = slugEdited ? customSlug : createSlugFromNames(brideName, groomName);

  useEffect(() => {
    document.title = 'Create Wedding | Shaadi Nyota';
    const previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'auto';

    return () => {
      document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

  useEffect(() => {
    if (!isConfigured || loading) return;
    if (!userId) {
      rememberSetupPlan(explicitPlan);
      rememberSetupTheme(initialTheme);
      window.location.href = '/signup' + setupQuery(explicitPlan, initialTheme);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    void (async () => {
      try {
        const { wedding, error: lookupError } = await getOwnedWeddingForUser(userId, { signal: controller.signal });
        if (!active) return;
        if (lookupError) throw new Error(lookupError);
        if (wedding) {
          rememberSetupPlan(null);
          rememberSetupTheme(null);
          setExistingWedding(true);
          return;
        }
        setError('');
        setAccountChecked(true);
      } catch {
        if (active) {
          setError('Could not check your wedding account. Please try again.');
          setAccountChecked(false);
        }
      } finally {
        window.clearTimeout(timer);
        if (active) setIsCheckingWedding(false);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [explicitPlan, initialTheme, isConfigured, loading, userId, accountCheckAttempt]);

  const handleSlugChange = (value: string) => {
    setSlugEdited(true);
    setSlug(createSlugFromNames(value, ''));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitInFlight.current || !accountChecked) return;
    setError('');

    if (!isConfigured) {
      setError('Supabase is not configured. Add your env vars before creating a wedding.');
      return;
    }
    if (!user) {
      window.location.href = '/login' + setupQuery(packageType === 'basic' ? 'basic' : 'rsvp', theme);
      return;
    }
    if (!brideName.trim()) {
      setError('Bride name is required.');
      return;
    }
    if (!groomName.trim()) {
      setError('Groom name is required.');
      return;
    }
    const slugError = validateWeddingSlug(slug.trim());
    if (slugError) {
      setError(slugError);
      return;
    }
    if (!packageType) {
      setError('Select a package.');
      return;
    }

    submitInFlight.current = true;
    setIsSubmitting(true);
    try {
      const result = await createWeddingShell({
        ownerId: user.id,
        brideName: brideName.trim(),
        groomName: groomName.trim(),
        displayName: displayName.trim() || suggestedDisplayName,
        slug: slug.trim(),
        packageType,
        themeKey: theme,
        pageTitle: `${displayName.trim() || suggestedDisplayName} | Shaadi Nyota`,
      });
      if (result.error) {
        setError(result.error);
        return;
      }

      if (result.wedding?.id && session?.access_token) {
        void recordGrowthMilestone('draft_saved', session.access_token, result.wedding.id);
      }
      rememberSetupPlan(null);
      rememberSetupTheme(null);
      window.location.href = '/dashboard';
    } catch {
      setError('Could not create your wedding. Your details are still here. Please try again.');
    } finally {
      submitInFlight.current = false;
      setIsSubmitting(false);
    }
  };

  if (loading || isCheckingWedding) {
    return (
      <main className="create-wedding-page">
        <section className="create-wedding-card">
          <p className="create-wedding-eyebrow">Shaadi Nyota</p>
          <h1>Checking your account</h1>
          <p>Please wait while we prepare your wedding workspace.</p>
        </section>
      </main>
    );
  }

  if (existingWedding) {
    const demo = Object.keys(catalogueDemos).find(path => catalogueDemos[path as keyof typeof catalogueDemos].theme === theme);
    return <main className="create-wedding-page"><section className="create-wedding-card">
      <h1>You already have a wedding website</h1>
      <p>Continue editing your existing wedding from the dashboard. Your demo selection hasn’t changed it.</p>
      <p><a href="/dashboard">Go to your wedding dashboard</a></p>
      <p><a href={demo ?? '/#openings'}>Back to the demo</a></p>
    </section></main>;
  }

  return (
    <main className="create-wedding-page">
      <section className="create-wedding-card">
        <p className="create-wedding-eyebrow">Shaadi Nyota</p>
        <h1>Create your wedding website</h1>
        <p className="create-wedding-copy">
          Start with the basic wedding details. Your website is created as a private draft that you can preview,
          and its public link goes live after payment verification and publishing.
        </p>

        {!isConfigured && (
          <div className="create-wedding-message error">
            Supabase env vars are missing. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to `.env`.
          </div>
        )}

        <form className="create-wedding-form" onSubmit={handleSubmit}>
          <div className="create-wedding-grid">
            <label>
              <span>Bride name</span>
              <input value={brideName} onChange={(event) => setBrideName(event.target.value)} required />
            </label>
            <label>
              <span>Groom name</span>
              <input value={groomName} onChange={(event) => setGroomName(event.target.value)} required />
            </label>
          </div>

          <label>
            <span>Display name</span>
            <input
              value={displayName}
              onChange={(event) => {
                setDisplayNameEdited(true);
                setDisplayName(event.target.value);
              }}
              placeholder="Ali & Sara"
            />
          </label>

          <label>
            <span>Website address</span>
            <div className="create-wedding-address-field">
              <span aria-hidden="true">shaadinyota.com/</span>
              <input
                value={slug}
                onChange={(event) => handleSlugChange(event.target.value)}
                required
                placeholder="bride-groom"
                aria-describedby="website-address-help"
              />
            </div>
            <small id="website-address-help" className="create-wedding-field-help">
              This will be the shareable link for your wedding website.
            </small>
          </label>

          <label>
            <span>Invitation style</span>
            <select value={theme} onChange={(event) => setSelectedTheme(validSetupTheme(event.target.value))}>
              {Object.values(templatePresets).map((template) => (
                <option key={template.key} value={template.key}>{template.displayName}</option>
              ))}
            </select>
          </label>

          <div className="package-selection">
            <div>
              <span>Package</span>
              <p>Basic includes a shared website link. Choose Pro for personalised schedules and event-wise RSVP.</p>
            </div>
            <div className="package-options">
              {activePackageOptions.map((option) => (
                <label
                  className={`package-option ${packageType === option.value ? 'selected' : ''}`}
                  key={option.value}
                >
                  <input
                    type="radio"
                    name="packageType"
                    value={option.value}
                    checked={packageType === option.value}
                    onChange={() => setPackageType(option.value)}
                  />
                  <strong>{getPackageDisplayLabel(option.value)}</strong>
                  {quote && <small>{formatRegionalPrice(option.value === 'basic' ? quote.amounts.basic : quote.amounts.rsvp, quote.currency)}</small>}
                  <small>{option.summary}</small>
                </label>
              ))}
            </div>
            {!quote && <MarketPriceStatus {...pricing} />}
          </div>

          {error && <div className="create-wedding-message error">{error}</div>}

          {!accountChecked && isConfigured && <button type="button" onClick={() => {
            setIsCheckingWedding(true);
            setAccountCheckAttempt(attempt => attempt + 1);
          }}>Retry account check</button>}
          <button type="submit" disabled={isSubmitting || !isConfigured || !accountChecked}>
            {isSubmitting ? 'Creating...' : 'Create Wedding'}
          </button>
        </form>
      </section>
    </main>
  );
}
