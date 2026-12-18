import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import {
  defaultOurStorySubtitle,
  defaultOurStoryText,
  defaultOurStoryTitle,
  DEFAULT_GUEST_RECORD_LIMIT,
  DEFAULT_INVITEE_LIMIT,
  sampleWeddingData,
  type PackageType,
  type PaymentStatus,
  type SampleWeddingData,
} from '../data/sampleWeddingData';
import { assetRegistry, getThemeDefaults } from '../data/assetRegistry';
import { normalizeTemplateKey } from '../data/templatePresets';

export interface OwnedWeddingRow {
  id: string;
  owner_id: string;
  created_by: string | null;
  slug: string;
  package_type: PackageType;
  status: 'draft' | 'published' | 'suspended';
  payment_status: PaymentStatus;
  theme_key: string;
  page_title: string | null;
  bride_name: string | null;
  groom_name: string | null;
  display_name: string | null;
  guest_record_limit: number | null;
  invitee_limit: number | null;
  published_at: string | null;
}

export interface CreateWeddingInput {
  ownerId: string;
  brideName: string;
  groomName: string;
  displayName: string;
  slug: string;
  packageType: PackageType;
  themeKey: string;
  pageTitle: string;
}

export interface UpdateWeddingShellInput {
  weddingId: string;
  brideName: string;
  groomName: string;
  displayName: string;
  slug: string;
  themeKey: string;
  pageTitle: string;
}

export interface UpdateWeddingPaymentInput {
  weddingId: string;
  paymentStatus: PaymentStatus;
}

const cloneWedding = (wedding: SampleWeddingData): SampleWeddingData => (
  JSON.parse(JSON.stringify(wedding)) as SampleWeddingData
);

export const defaultThemeKey = 'envelope-opening';

const getAssetById = <T extends { id: string }>(assets: T[], id: string) => (
  assets.find((asset) => asset.id === id)
);

const getTemplateCreationDefaults = (templateKey: string) => {
  const normalizedTemplateKey = normalizeTemplateKey(templateKey);
  const defaults = getThemeDefaults(normalizedTemplateKey);
  const openingAnimation = getAssetById(assetRegistry.sections.openingReveal.animations, defaults.openingRevealAnimationId);
  const revealedImage = getAssetById(assetRegistry.sections.openingReveal.revealedImages, defaults.revealedImageId);
  const storyImage = getAssetById(assetRegistry.sections.ourStory.images, defaults.ourStoryImageId);
  const audio = getAssetById(assetRegistry.sections.audio, defaults.audioId);
  const closingImages = defaults.closingPresetPhotoIds
    .map((id) => getAssetById(assetRegistry.sections.closingGallery.presetPhotos, id)?.src)
    .filter((src): src is string => Boolean(src));

  return {
    normalizedTemplateKey,
    hero: {
      revealStyle: openingAnimation?.revealStyle ?? sampleWeddingData.hero.revealStyle,
      revealCtaText: sampleWeddingData.hero.revealCtaText,
      scrollHintText: sampleWeddingData.hero.scrollHintText,
      videoSrc: openingAnimation?.videoSrc ?? sampleWeddingData.hero.videoSrc,
      posterSrc: openingAnimation?.posterSrc ?? sampleWeddingData.hero.posterSrc,
      skipRevealImage: sampleWeddingData.hero.skipRevealImage,
      revealImageSrc: revealedImage?.src ?? sampleWeddingData.hero.revealImageSrc,
      revealImageType: revealedImage?.imageType ?? sampleWeddingData.hero.revealImageType,
      revealImageAlt: revealedImage?.altText ?? sampleWeddingData.hero.revealImageAlt,
      revealImageShowAtSeconds: openingAnimation?.revealImageShowAtSeconds ?? sampleWeddingData.hero.revealImageShowAtSeconds,
      heroFadeAtSeconds: openingAnimation?.heroFadeAtSeconds ?? sampleWeddingData.hero.heroFadeAtSeconds,
    },
    music: {
      audioSrc: audio?.src ?? sampleWeddingData.music.audioSrc,
      title: audio?.label ?? sampleWeddingData.music.title,
    },
    storyImageSrc: storyImage?.src ?? sampleWeddingData.couple.backgroundImageSrc,
    storyImageAlt: storyImage?.altText ?? sampleWeddingData.couple.imageAlt,
    closingImages,
  };
};

export const createSlugFromNames = (brideName: string, groomName: string) => {
  return [brideName, groomName]
    .join(' ')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
};

const reservedWeddingSlugs = new Set([
  'admin', 'api', 'assets', 'checkout', 'create-wedding', 'dashboard', 'forgot-password',
  'login', 'marketing-envelope-preview', 'privacy-policy', 'refund-policy', 'reset-password',
  'signup', 'templates', 'terms',
]);

export function validateWeddingSlug(slug: string): string {
  if (!slug.trim()) return 'Website address is required.';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return 'Use lowercase letters, numbers, and hyphens only.';
  if (reservedWeddingSlugs.has(slug)) return 'This website address is reserved. Please choose a different address.';
  return '';
}

export const buildWeddingShellFromRow = (row: OwnedWeddingRow): SampleWeddingData => {
  const fallback = cloneWedding(sampleWeddingData);
  const displayName = row.display_name || [row.groom_name, row.bride_name].filter(Boolean).join(' & ') || 'Your Wedding';

  return {
    ...fallback,
    wedding: {
      ...fallback.wedding,
      slug: row.slug,
      packageType: row.package_type,
      status: row.status,
      paymentStatus: row.payment_status,
      themeKey: row.theme_key,
      pageTitle: row.page_title || `${displayName} | Shaadi Nyota`,
      guestRecordLimit: row.guest_record_limit ?? DEFAULT_GUEST_RECORD_LIMIT,
      inviteeLimit: row.invitee_limit ?? DEFAULT_INVITEE_LIMIT,
    },
    couple: {
      ...fallback.couple,
      brideName: row.bride_name || '',
      groomName: row.groom_name || '',
      displayName,
      enabled: true,
      introLine: defaultOurStorySubtitle,
      storyTitle: defaultOurStoryTitle,
      storyText: defaultOurStoryText,
    },
    rsvp: {
      ...fallback.rsvp,
      guests: [],
    },
    closing: {
      ...fallback.closing,
      coupleDisplayName: displayName,
    },
  };
};

export const getOwnedWeddingForUser = async (
  userId: string,
  options: { signal?: AbortSignal; client?: SupabaseClient } = {}
) => {
  const client = options.client ?? supabase;
  if (!client) return { wedding: null, error: 'Supabase is not configured.' };

  const query = client
    .from('weddings')
    .select('id, owner_id, created_by, slug, package_type, status, payment_status, theme_key, page_title, bride_name, groom_name, display_name, guest_record_limit, invitee_limit, published_at')
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })
    .limit(1);

  if (options.signal) query.abortSignal(options.signal);
  const { data, error } = await query.maybeSingle();

  return {
    wedding: data as OwnedWeddingRow | null,
    error: error?.message ?? null,
  };
};

export const updateWeddingShell = async (input: UpdateWeddingShellInput) => {
  const slugError = validateWeddingSlug(input.slug);
  if (slugError) return { error: slugError };
  if (!supabase) return { error: 'Supabase is not configured.' };

  const { error } = await supabase
    .from('weddings')
    .update({
      bride_name: input.brideName,
      groom_name: input.groomName,
      display_name: input.displayName,
      slug: input.slug,
      theme_key: input.themeKey,
      page_title: input.pageTitle,
    })
    .eq('id', input.weddingId);

  if (error) {
    if (error.code === '23503' && error.message.includes('weddings_theme_key_fkey')) {
      return {
        error: `Template "${input.themeKey}" is not available in Supabase yet. Run supabase/seed.sql so the themes table includes this template.`,
      };
    }

    return {
      error: error.code === '23505'
        ? 'This website address is already in use. Please choose a different address.'
        : error.message,
    };
  }

  return { error: null };
};

export const updateWeddingPaymentStatus = async (input: UpdateWeddingPaymentInput) => {
  if (!supabase) return { error: 'Supabase is not configured.', paymentStatus: null };

  if (input.paymentStatus !== 'manual_pending') {
    return { error: 'Couples can only request payment verification from the dashboard.', paymentStatus: null };
  }

  try {
    const { data, error } = await supabase.rpc('request_payment_verification', {
      wedding_id: input.weddingId,
    });
    if (error) return { error: error.message, paymentStatus: null };
    const status: unknown = data?.payment_status;
    if (status === 'paid' || status === 'manual_pending' || status === 'ref_pending') {
      return { error: null, paymentStatus: status as PaymentStatus };
    }
    return { error: 'Could not confirm the payment verification request. Please try again.', paymentStatus: null };
  } catch {
    return { error: 'Could not request payment verification. Please try again.', paymentStatus: null };
  }
};

export const getOwnedWeddingForCurrentUser = async () => {
  if (!supabase) return { wedding: null, error: 'Supabase is not configured.' };

  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    return { wedding: null, error: userError?.message ?? 'No logged-in user.' };
  }

  return getOwnedWeddingForUser(userData.user.id);
};

export const createWeddingShell = async (input: CreateWeddingInput) => {
  const slugError = validateWeddingSlug(input.slug);
  if (slugError) return { wedding: null, error: slugError };
  if (!supabase) return { wedding: null, error: 'Supabase is not configured.' };
  const existing = await getOwnedWeddingForUser(input.ownerId);
  if (existing.error) return { wedding: null, error: 'Could not check your existing wedding. Please try again.' };
  if (existing.wedding) return { wedding: existing.wedding, error: null };
  const templateDefaults = getTemplateCreationDefaults(input.themeKey);

  const { data: wedding, error: weddingError } = await supabase
    .from('weddings')
    .insert({
      owner_id: input.ownerId,
      created_by: input.ownerId,
      bride_name: input.brideName,
      groom_name: input.groomName,
      display_name: input.displayName,
      slug: input.slug,
      package_type: input.packageType,
      status: 'draft',
      payment_status: 'unpaid',
      theme_key: templateDefaults.normalizedTemplateKey,
      page_title: input.pageTitle,
    })
    .select('id, owner_id, created_by, slug, package_type, status, payment_status, theme_key, page_title, bride_name, groom_name, display_name, guest_record_limit, invitee_limit, published_at')
    .single();

  if (weddingError || !wedding) {
    // A response can be lost after the database has created the wedding.
    const latest = await getOwnedWeddingForUser(input.ownerId);
    if (latest.wedding) return { wedding: latest.wedding, error: null };
    return {
      wedding: null,
      error: weddingError?.code === '23505'
        ? 'This website address is already in use. Please choose a different address.'
        : weddingError?.message ?? 'Unable to create wedding.',
    };
  }

  const defaults = sampleWeddingData;
  const { error: settingsError } = await supabase
    .from('wedding_settings')
    .insert({
      wedding_id: wedding.id,
      hero_reveal_style: templateDefaults.hero.revealStyle,
      hero_reveal_cta_text: templateDefaults.hero.revealCtaText,
      hero_scroll_hint_text: templateDefaults.hero.scrollHintText,
      hero_video_src: templateDefaults.hero.videoSrc,
      hero_poster_src: templateDefaults.hero.posterSrc,
      hero_skip_reveal_image: templateDefaults.hero.skipRevealImage === true,
      hero_reveal_image_src: templateDefaults.hero.revealImageSrc,
      hero_reveal_image_type: templateDefaults.hero.revealImageType,
      hero_reveal_image_alt: templateDefaults.hero.revealImageAlt,
      hero_reveal_image_show_at_seconds: templateDefaults.hero.revealImageShowAtSeconds,
      hero_fade_at_seconds: templateDefaults.hero.heroFadeAtSeconds,
      music_audio_src: templateDefaults.music.audioSrc,
      music_title: templateDefaults.music.title,
      couple_enabled: true,
      couple_intro_line: defaultOurStorySubtitle,
      couple_blessing_line: defaults.couple.blessingLine,
      couple_background_image_src: templateDefaults.storyImageSrc,
      story_title: defaultOurStoryTitle,
      story_text: defaultOurStoryText,
      story_image_src: templateDefaults.storyImageSrc,
      story_image_alt: templateDefaults.storyImageAlt,
      rsvp_enabled: defaults.rsvp.enabled,
      rsvp_title: defaults.rsvp.title,
      rsvp_subtitle: defaults.rsvp.subtitle,
      rsvp_labels: {
        nameQuestion: defaults.rsvp.nameQuestion,
        namePlaceholder: defaults.rsvp.namePlaceholder,
        attendanceQuestion: defaults.rsvp.attendanceQuestion,
        phoneQuestion: defaults.rsvp.phoneQuestion,
        phonePlaceholder: defaults.rsvp.phonePlaceholder,
        responseOptions: defaults.rsvp.responseOptions,
      },
      rsvp_meal_preference_enabled: defaults.rsvp.mealPreferenceEnabled,
      rsvp_meal_options: defaults.rsvp.mealOptions,
      rsvp_success_message: defaults.rsvp.successMessage,
      closing_include_photos: templateDefaults.closingImages.length > 0,
      closing_layout: templateDefaults.closingImages.length > 0 ? 'gallery' : 'simple',
      closing_line: defaults.closing.closingLine,
      closing_couple_display_name: input.displayName,
      closing_message: defaults.closing.message,
      closing_carousel_images: templateDefaults.closingImages,
      closing_frame_image_src: defaults.closing.frameImageSrc,
    });

  if (settingsError) {
    // The wedding was created. Dashboard settings can be saved on its first
    // edit, so avoid encouraging the customer to create a second wedding.
    console.warn('Could not initialize wedding settings', settingsError.message);
  }

  return {
    wedding: wedding as OwnedWeddingRow,
    error: null,
  };
};
