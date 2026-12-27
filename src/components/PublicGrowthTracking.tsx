import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { activateGrowthPage, readGrowthConsent, setGrowthConsent, syncGrowthConsent, trackGrowth, type GrowthCategory } from '../lib/growthTracking';
import { catalogueDemo } from '../lib/publicGrowthPages';
import './PublicGrowthTracking.css';

export default function PublicGrowthTracking({ path, title, category = 'home', target }: {
  path: string; title: string; category?: GrowthCategory; target?: HTMLElement | null;
}) {
  const [consent, setConsent] = useState<ReturnType<typeof readGrowthConsent>>(null);
  const [preferences, setPreferences] = useState(false);
  const enabled = import.meta.env.PROD && import.meta.env.VITE_GROWTH_PRODUCTION === 'true';
  useEffect(() => {
    if (!enabled) return;
    const page = { path, title, category };
    queueMicrotask(() => setConsent(readGrowthConsent()));
    activateGrowthPage(page);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) {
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
        trackGrowth('create_click', { plan, style, placement });
        if (plan) trackGrowth('plan_select', { plan, style, placement });
        if (style) trackGrowth('use_style', { plan, style, placement });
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
  if (!enabled || target === null) return null;
  const choose = (value: 'granted' | 'denied') => {
    setGrowthConsent(value);
    setConsent(value);
    setPreferences(false);
    if (value === 'granted') activateGrowthPage({ path, title, category });
  };
  const controls = consent === null || preferences ? (
    <aside className="growth-consent" aria-label="Analytics preferences">
      <p>Allow optional analytics to help us improve Shaadi Nyota. <a href="/privacy-policy">Privacy policy</a></p>
      <div><button type="button" onClick={() => choose('denied')}>Decline</button>
        <button type="button" onClick={() => choose('granted')}>Allow analytics</button></div>
    </aside>
  ) : <div className="growth-preferences"><button type="button" onClick={() => setPreferences(true)}>Analytics preferences</button></div>;
  return target ? createPortal(controls, target) : controls;
}
