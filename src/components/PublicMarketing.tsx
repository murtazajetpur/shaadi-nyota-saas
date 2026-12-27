import MarketingHome from './MarketingHome';
import PublicGrowthTracking from './PublicGrowthTracking';
import { homeMetadata } from '../lib/publicGrowthPages';

export default function PublicMarketing({ path }: { path: string }) {
  return (
    <>
      <PublicGrowthTracking path={path} title={homeMetadata.title} />
      <MarketingHome />
    </>
  );
}
