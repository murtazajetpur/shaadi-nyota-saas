import { getOptimizedAssetPath, resolveAssetPath } from './assetRegistry';

export const tallOpeningRevealAspectRatioMax = 0.48;

const tallOpeningRevealVideoBySrc: Record<string, string> = {
  '/assets/hero-v1.mp4': '/assets/opening-reveal/envelope/videos/opening-envelope-video-1x2.mp4',
  '/assets/opening-reveal/envelope/videos/opening-envelope-video.mp4': '/assets/opening-reveal/envelope/videos/opening-envelope-video-1x2.mp4',
  '/assets/opening-reveal/envelope/videos/opening-envelope-video-optimized.mp4': '/assets/opening-reveal/envelope/videos/opening-envelope-video-1x2.mp4',
  '/assets/theme-2/main-hero-video.mp4': '/assets/opening-reveal/scroll/videos/opening-scroll-video-1x2.mp4',
  '/assets/opening-reveal/scroll/videos/opening-scroll-video.mp4': '/assets/opening-reveal/scroll/videos/opening-scroll-video-1x2.mp4',
  '/assets/opening-reveal/scroll/videos/opening-scroll-video-optimized.mp4': '/assets/opening-reveal/scroll/videos/opening-scroll-video-1x2.mp4',
  '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-01.mp4': '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-1x2.mp4',
  '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-01-optimized.mp4': '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-1x2.mp4',
};

// Each poster is extracted from frame zero of its corresponding encoded video.
const openingPosterByVideoSrc: Record<string, string> = {
  '/assets/opening-reveal/envelope/videos/opening-envelope-video-optimized.mp4': '/assets/opening-reveal/envelope/posters/opening-envelope-first-frame.webp',
  '/assets/opening-reveal/envelope/videos/opening-envelope-video-1x2.mp4': '/assets/opening-reveal/envelope/posters/opening-envelope-first-frame-1x2.webp',
  '/assets/opening-reveal/scroll/videos/opening-scroll-video-optimized.mp4': '/assets/opening-reveal/scroll/posters/opening-scroll-first-frame.webp',
  '/assets/opening-reveal/scroll/videos/opening-scroll-video-1x2.mp4': '/assets/opening-reveal/scroll/posters/opening-scroll-first-frame-1x2.webp',
  '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-01-optimized.mp4': '/assets/opening-reveal/palace-door/posters/opening-palace-door-first-frame.webp',
  '/assets/opening-reveal/palace-door/videos/opening-palace-door-video-1x2.mp4': '/assets/opening-reveal/palace-door/posters/opening-palace-door-first-frame-1x2.webp',
};

export const getOpeningRevealPosterSrc = (videoSrc?: string | null, fallbackPosterSrc?: string | null) =>
  openingPosterByVideoSrc[resolveAssetPath(videoSrc)] ?? getOptimizedAssetPath(fallbackPosterSrc);

export const shouldUseTallOpeningRevealVideo = (width: number, height: number) => {
  if (!width || !height) return false;
  return width / height <= tallOpeningRevealAspectRatioMax;
};

export const getTallOpeningRevealVideoSrc = (videoSrc?: string | null) => {
  if (!videoSrc) return '';
  const resolvedSrc = resolveAssetPath(videoSrc);
  return tallOpeningRevealVideoBySrc[resolvedSrc] ?? tallOpeningRevealVideoBySrc[videoSrc] ?? '';
};

export const getOpeningRevealVideoSrcForViewport = (
  videoSrc: string | undefined | null,
  width: number,
  height: number,
) => {
  const resolvedSrc = resolveAssetPath(videoSrc);
  if (!shouldUseTallOpeningRevealVideo(width, height)) return resolvedSrc;
  return getTallOpeningRevealVideoSrc(videoSrc) || resolvedSrc;
};
