import { renderToString } from 'react-dom/server';
import PublicMarketing from './components/PublicMarketing';
import { guidePages, homeMetadata, publicPreviewImage, siteOrigin } from './lib/publicGrowthPages';

export const indexablePages = [{ path: '/', ...homeMetadata }, ...guidePages];
export function renderMarketing(path: string) { return renderToString(<PublicMarketing path={path} />); }
export { siteOrigin, publicPreviewImage };
