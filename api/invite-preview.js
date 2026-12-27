import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const defaultPreviewImage = '/assets/brand/shaadi-nyota-logo.png';
const appRoutes = new Set([
  'admin', 'api', 'assets', 'checkout', 'create-wedding', 'dashboard', 'forgot-password',
  'login', 'marketing-envelope-preview', 'privacy-policy', 'refund-policy', 'reset-password',
  'signup', 'templates', 'terms',
]);

const firstQueryValue = (value) => Array.isArray(value) ? value[0] : value;

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const getRequestOrigin = (request) => {
  const configuredHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  const forwardedHost = firstQueryValue(request.headers['x-forwarded-host']);
  const candidateHost = configuredHost || forwardedHost || request.headers.host || 'www.shaadinyota.com';
  const host = /^[a-z0-9.-]+(?::\d+)?$/i.test(candidateHost) ? candidateHost : 'www.shaadinyota.com';
  const protocol = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
  return `${protocol}://${host}`;
};

const toAbsoluteUrl = (value, origin) => {
  if (!value) return `${origin}${defaultPreviewImage}`;
  if (/^https?:\/\//i.test(value)) return value;
  return `${origin}${value.startsWith('/') ? value : `/${value}`}`;
};

const getInvitePreviewSettings = async (slug, kind, inviteCode) => {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) return null;

  const signal = AbortSignal.timeout(5000);
  const headers = {
    apikey: supabaseAnonKey,
    authorization: `Bearer ${supabaseAnonKey}`,
    'content-type': 'application/json',
  };

  if (kind !== 'public') {
    const isGroup = kind === 'group';
    const rpc = isGroup ? 'get_public_open_invitation_by_code' : 'get_public_invite_by_code';
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${rpc}`, {
      method: 'POST',
      signal,
      headers,
      body: JSON.stringify({ wedding_slug: slug, [isGroup ? 'open_invite_code' : 'invite_code']: inviteCode }),
    });
    return response.ok ? response.json() : null;
  }

  const weddingQuery = new URLSearchParams({
    slug: `eq.${slug}`,
    status: 'eq.published',
    payment_status: 'eq.paid',
    select: 'id,display_name,bride_name,groom_name,page_title',
    limit: '1',
  });
  const weddingResponse = await fetch(`${supabaseUrl}/rest/v1/weddings?${weddingQuery}`, { headers, signal });
  if (!weddingResponse.ok) return null;
  const [wedding] = await weddingResponse.json();
  if (!wedding) return null;
  const settingsQuery = new URLSearchParams({
    wedding_id: `eq.${wedding.id}`,
    select: 'whatsapp_preview_title,whatsapp_preview_description,whatsapp_preview_image_src,hero_reveal_image_src',
    limit: '1',
  });
  const settingsResponse = await fetch(`${supabaseUrl}/rest/v1/wedding_settings?${settingsQuery}`, { headers, signal });
  const settings = settingsResponse.ok ? (await settingsResponse.json())[0] : null;
  return { wedding, settings };
};

const injectPreviewMeta = (html, metadata) => {
  const cleanedHtml = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["'](?:description|robots)["'][^>]*>/gi, '')
    .replace(/<meta\s+(?:property|name)=["'](?:og|twitter):[^"']+["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '');

  const tags = [
    `<title>${escapeHtml(metadata.title)}</title>`,
    `<meta name="description" content="${escapeHtml(metadata.description)}">`,
    '<meta name="robots" content="noindex, nofollow">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="Shaadi Nyota">',
    `<meta property="og:title" content="${escapeHtml(metadata.title)}">`,
    `<meta property="og:description" content="${escapeHtml(metadata.description)}">`,
    `<meta property="og:image" content="${escapeHtml(metadata.imageUrl)}">`,
    `<meta property="og:url" content="${escapeHtml(metadata.canonicalUrl)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escapeHtml(metadata.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(metadata.description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(metadata.imageUrl)}">`,
    `<link rel="canonical" href="${escapeHtml(metadata.canonicalUrl)}">`,
  ].join('\n  ');

  return cleanedHtml.replace('<head>', `<head>\n  ${tags}`);
};

export default async function handler(request, response) {
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  const slug = firstQueryValue(request.query.slug)?.trim().toLowerCase();
  const groupCode = firstQueryValue(request.query.groupCode)?.trim();
  const guestCode = firstQueryValue(request.query.guestCode)?.trim();
  const kind = groupCode ? 'group' : guestCode ? 'personalized' : 'public';
  const inviteCode = groupCode || guestCode;
  if (!slug || !/^[a-z0-9-]+$/.test(slug) || (inviteCode && !/^[a-zA-Z0-9_-]+$/.test(inviteCode))) {
    return response.status(400).send('Invalid invitation link.');
  }

  let html;
  try {
    html = await readFile(join(process.cwd(), 'dist', 'app-shell.html'), 'utf8');
  } catch {
    return response.status(500).send('Could not load the invitation website.');
  }

  if (kind === 'public' && appRoutes.has(slug)) {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    return response.status(200).send(html);
  }

  let payload = null;
  try {
    payload = await getInvitePreviewSettings(slug, kind, inviteCode);
  } catch {
    payload = null;
  }

  const wedding = payload?.wedding;
  const settings = payload?.settings;
  const coupleName = wedding?.display_name
    || [wedding?.groom_name, wedding?.bride_name].filter(Boolean).join(' & ')
    || 'Wedding';
  const title = settings?.whatsapp_preview_title?.trim()
    || wedding?.page_title?.trim()
    || `${coupleName} Invitation`;
  const description = settings?.whatsapp_preview_description?.trim()
    || (wedding ? `You are invited to celebrate ${coupleName}. Open your wedding invitation.` : 'Open your wedding invitation on Shaadi Nyota.');
  const origin = getRequestOrigin(request);
  const imageUrl = toAbsoluteUrl(
    settings?.whatsapp_preview_image_src || settings?.hero_reveal_image_src,
    origin
  );
  const path = kind === 'public' ? `/${encodeURIComponent(slug)}`
    : `/${encodeURIComponent(slug)}/${kind === 'group' ? 'open' : 'invite'}/${encodeURIComponent(inviteCode)}`;
  const canonicalUrl = origin + path;
  const output = injectPreviewMeta(html, { title, description, imageUrl, canonicalUrl });

  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.setHeader('Cache-Control', 'private, no-store');
  return response.status(200).send(output);
}
