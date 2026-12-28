import { useEffect, useState } from 'react';
import { activateGrowthPage, canSendGrowthGa, demoNavigationBudgetMs, readGrowthConsent, setGrowthConsent, syncGrowthConsent, trackGrowth, type GrowthCategory } from '../lib/growthTracking';
import { catalogueDemo } from '../lib/publicGrowthPages';
import './PublicGrowthTracking.css';

export default function PublicGrowthTracking({ path, title, category = 'home' }: {
  path: string; title: string; category?: GrowthCategory;
}) {
  const [consent, setConsent] = useState<ReturnType<typeof readGrowthConsent> | undefined>(undefined);
  const [manageChoice, setManageChoice] = useState(false);
  const enabled = import.meta.env.DEV || (import.meta.env.PROD && import.meta.env.VITE_GROWTH_PRODUCTION === 'true');
  useEffect(() => {
    if (!enabled) return;
    const page = { path, title, category };
    queueMicrotask(() => {
      setConsent(readGrowthConsent());
      setManageChoice(new URLSearchParams(location.search).get('cookies') === 'manage');
    });
    activateGrowthPage(page);
    let navigationPending = false;
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
        navigationPending = false;
        syncGrowthConsent();
        setConsent(readGrowthConsent());
        activateGrowthPage(page, true);
      }
    };
    const preferencesChanged = (event: StorageEvent) => {
      if (event.key !== 'sn-growth-consent' && event.key !== null) return;
      syncGrowthConsent();
      setConsent(readGrowthConsent());
      activateGrowthPage(page);
    };
    const click = (event: MouseEvent) => {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      const anchor = event.target.closest('a');
      if (!anchor?.getAttribute('href')) return;
      const target = new URL(anchor.href);
      if (target.origin === location.origin && target.pathname === '/create-wedding') {
        const plan = target.searchParams.get('plan') ?? undefined;
        const style = target.searchParams.get('theme') ?? catalogueDemo(path)?.theme;
        const placement = anchor.dataset.placement ?? (category === 'demo' ? 'demo' : category);
        const events = ['create_click', ...(plan ? ['plan_select'] as const : []), ...(style ? ['use_style'] as const : [])] as const;
        const dimensions = { plan, style, placement };
        const canWaitForTag = category === 'demo' && style && canSendGrowthGa() && event.button === 0
          && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
          && (!anchor.target || anchor.target === '_self') && !anchor.hasAttribute('download');
        if (!canWaitForTag) {
          events.forEach(name => trackGrowth(name, dimensions));
          return;
        }

        event.preventDefault();
        if (navigationPending) return;
        navigationPending = true;
        let outstanding = events.length;
        let navigated = false;
        const navigate = () => {
          if (navigated) return;
          navigated = true;
          window.clearTimeout(timer);
          window.location.assign(target.href);
        };
        // Let Analytics hand off the click batch, with a hard cap for slow or blocked tags.
        const timer = window.setTimeout(navigate, demoNavigationBudgetMs());
        events.forEach(name => {
          let acknowledged = false;
          trackGrowth(name, dimensions, () => {
            if (acknowledged) return;
            acknowledged = true;
            outstanding -= 1;
            if (outstanding === 0) navigate();
          });
        });
      } else if (target.hostname === 'wa.me') {
        trackGrowth('support_click');
      }
    };
    window.addEventListener('pageshow', restore);
    window.addEventListener('storage', preferencesChanged);
    document.addEventListener('click', click);
    return () => {
      window.removeEventListener('pageshow', restore);
      window.removeEventListener('storage', preferencesChanged);
      document.removeEventListener('click', click);
    };
  }, [enabled, path, title, category]);
  if (!enabled || consent === undefined || (consent !== null && !manageChoice)) return null;

  const choose = (value: 'granted' | 'denied') => {
    setGrowthConsent(value);
    setConsent(value);
    if (manageChoice) {
      const url = new URL(location.href);
      url.searchParams.delete('cookies');
      history.replaceState(history.state, '', url);
      setManageChoice(false);
    }
    if (value === 'granted') activateGrowthPage({ path, title, category });
  };

  return (
    <aside className={category === 'demo' ? 'growth-cookie-banner growth-cookie-banner--demo' : 'growth-cookie-banner'} aria-label="Cookie choices">
      <p>We use optional cookies to measure website visits. <a href="/privacy-policy#analytics-heading">Privacy policy</a></p>
      <div className="growth-cookie-actions">
        <button type="button" onClick={() => choose('denied')}>Reject optional cookies</button>
        <button type="button" onClick={() => choose('granted')}>Accept cookies</button>
      </div>
    </aside>
  );
}
