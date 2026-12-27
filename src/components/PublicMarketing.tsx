import MarketingHome from './MarketingHome';
import PublicGrowthTracking from './PublicGrowthTracking';
import GrowthGuide from './GrowthGuide';
import { guidePage, homeMetadata } from '../lib/publicGrowthPages';

export default function PublicMarketing({ path }: { path: string }) {
  const guide = guidePage(path);
  return <>
    {guide
      ? <div className="growth-guide-page"><GrowthGuide path={path} heading={guide.heading} /></div>
      : <MarketingHome />}
    <PublicGrowthTracking path={path} title={guide?.title ?? homeMetadata.title} category={guide ? 'guide' : 'home'} />
  </>;
}
