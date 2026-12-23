import { useState, useRef, useEffect, useEffectEvent } from 'react';
import './Hero.css';
import type { SampleWeddingData } from '../data/sampleWeddingData';
import { getOpeningRevealCrossfadeProgress } from '../data/openingReveal';
import { useOpeningRevealVideoSrc } from '../hooks/useOpeningRevealVideoSrc';
import OpeningRevealScrollPrompt from './OpeningRevealScrollPrompt';
import { getOptimizedAssetPath, resolveAssetPath } from '../data/assetRegistry';
import { getOpeningRevealPosterSrc } from '../data/openingRevealVideoVariants';

interface HeroProps {
    hero: SampleWeddingData['hero'];
    audioSrc: string;
    onHeroStart: () => void;
    onGaneshaReveal: () => void;
    onHeroComplete: () => void;
    onSkipRevealProgress?: (progress: number) => void;
    audioElementId?: string;
    enableResponsiveVideo?: boolean;
    showScrollPrompt?: boolean;
    previewMode?: boolean;
}

export default function Hero({ hero, audioSrc, onHeroStart, onGaneshaReveal, onHeroComplete, onSkipRevealProgress, audioElementId, enableResponsiveVideo = true, showScrollPrompt = false, previewMode = false }: HeroProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const responsiveVideoSrc = useOpeningRevealVideoSrc(hero.videoSrc);
    const [lockedVideoSrc, setLockedVideoSrc] = useState<string | null>(null);
    const videoSrc = lockedVideoSrc ?? (enableResponsiveVideo ? responsiveVideoSrc : resolveAssetPath(hero.videoSrc));
    const posterSrc = getOpeningRevealPosterSrc(videoSrc, hero.posterSrc);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [ctaFadingOut, setCtaFadingOut] = useState(false);
    const [readyVideoSrc, setReadyVideoSrc] = useState<string | null>(null);
    const [failedVideoSrc, setFailedVideoSrc] = useState<string | null>(null);
    const [downloadAttempt, setDownloadAttempt] = useState(0);
    const [downloadedVideo, setDownloadedVideo] = useState<{ source: string; attempt: number; url: string; complete: boolean } | null>(null);
    const currentDownload = downloadedVideo?.source === videoSrc && downloadedVideo.attempt === downloadAttempt ? downloadedVideo : null;
    const mediaUrl = currentDownload?.url;
    const hasPlayableFrames = Boolean(mediaUrl && readyVideoSrc === mediaUrl);
    // A complete local download is enough to accept a user gesture, even when
    // the browser defers decoding until play() is called. Keep the poster visible
    // until the decoder confirms readiness or playback presents its first frame.
    const isVideoReady = previewMode || Boolean(currentDownload?.complete || hasPlayableFrames);
    const videoUnavailable = !videoSrc.trim() || failedVideoSrc === videoSrc;
    const [openingComplete, setOpeningComplete] = useState(false);
    const skipRevealImage = hero.skipRevealImage === true;
    const [revealImageOpacity, setRevealImageOpacity] = useState(previewMode && !skipRevealImage ? 1 : 0);
    const [isCompleting, setIsCompleting] = useState(false);
    const revealedRef = useRef(false);
    const completeTimeoutRef = useRef<number | null>(null);
    const skipRevealTransitionStartedRef = useRef(false);
    const hasStartedRef = useRef(false);
    const openingRequestedRef = useRef(false);
    const playAttemptRef = useRef(0);
    const firstFrameCallbackRef = useRef<number | null>(null);


    const getAudioElement = () => {
        if (audioElementId) {
            return document.getElementById(audioElementId) as HTMLAudioElement | null;
        }
        return document.querySelector('audio') as HTMLAudioElement | null;
    };
    const handleVideoReady = () => {
        const video = videoRef.current;
        if (!mediaUrl || !video || video.error) return;
        const requiredState = currentDownload?.complete ? HTMLMediaElement.HAVE_FUTURE_DATA : HTMLMediaElement.HAVE_ENOUGH_DATA;
        if (video.readyState < requiredState) return;
        setReadyVideoSrc(mediaUrl);
        setFailedVideoSrc(null);
    };

    useEffect(() => {
        if (previewMode || !videoSrc.trim() || openingComplete) return;
        const controller = new AbortController();
        let objectUrl: string | undefined;
        const timer = window.setTimeout(() => {
            setFailedVideoSrc(videoSrc);
            controller.abort();
        }, 60000);

        // Media preload can stop after a few frames. Fetch the small opening clip
        // in full so pressing Reveal cannot start a partially downloaded video.
        void (async () => {
            try {
                const response = await fetch(videoSrc, { signal: controller.signal });
                if (response.status !== 200) throw new Error('Opening video is unavailable or incomplete.');
                const blob = await response.blob();
                if (!blob.size || (blob.type && !blob.type.startsWith('video/') && blob.type !== 'application/octet-stream')) {
                    throw new Error('Invalid opening video.');
                }
                if (controller.signal.aborted) return;
                objectUrl = URL.createObjectURL(blob);
                setDownloadedVideo({ source: videoSrc, attempt: downloadAttempt, url: objectUrl, complete: true });
            } catch {
                if (controller.signal.aborted) return;
                if (new URL(videoSrc, window.location.href).origin !== window.location.origin) {
                    // Keep compatibility with externally hosted videos that allow
                    // media playback but do not allow cross-origin fetches.
                    setDownloadedVideo({ source: videoSrc, attempt: downloadAttempt, url: videoSrc, complete: false });
                } else {
                    setFailedVideoSrc(videoSrc);
                }
            } finally {
                window.clearTimeout(timer);
            }
        })();

        return () => {
            controller.abort();
            window.clearTimeout(timer);
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [previewMode, videoSrc, downloadAttempt, openingComplete]);

    useEffect(() => {
        if (previewMode || !mediaUrl || isVideoReady || videoUnavailable || openingComplete) return;
        const timer = window.setTimeout(() => setFailedVideoSrc(videoSrc), 15000);
        return () => window.clearTimeout(timer);
    }, [previewMode, mediaUrl, isVideoReady, videoUnavailable, openingComplete, videoSrc]);

    useEffect(() => {
        if (skipRevealImage || !hero.revealImageSrc) return;
        const revealImage = new Image();
        revealImage.src = getOptimizedAssetPath(hero.revealImageSrc);
    }, [hero.revealImageSrc, skipRevealImage]);

    useEffect(() => {
        const video = videoRef.current;
        return () => {
            if (completeTimeoutRef.current !== null) {
                window.clearTimeout(completeTimeoutRef.current);
            }
            if (firstFrameCallbackRef.current !== null) video?.cancelVideoFrameCallback?.(firstFrameCallbackRef.current);
        };
    }, []);

    const playAudioFromGesture = () => {
        const audio = getAudioElement();
        if (!audio || !audio.paused || audio.muted) return;
        if (!audio.getAttribute('src')) audio.setAttribute('src', audioSrc);
        audio.volume = 0;
        audio.play().catch(() => { /* Music is optional. */ });
    };

    const startInvitation = () => {
        if (hasStartedRef.current) return;
        hasStartedRef.current = true;
        onHeroStart();
    };

    const finishWithoutVideo = () => {
        if (completeTimeoutRef.current !== null) return;
        openingRequestedRef.current = true;
        playAttemptRef.current += 1;
        cancelFirstFrameCallback();
        setFailedVideoSrc(videoSrc);
        setCtaFadingOut(true);
        setIsPlaying(false);
        setIsBuffering(false);
        videoRef.current?.pause();
        startInvitation();
        if (!skipRevealImage && !revealedRef.current) {
            revealedRef.current = true;
            onGaneshaReveal();
        }
        completeHeroAfterRevealSettles();
    };

    const handleTap = () => {
        if (openingRequestedRef.current) return;
        const video = videoRef.current;
        if (!mediaUrl || !video || video.error) {
            recoverPlaybackFailure();
            return;
        }
        // The click itself authorizes playback, even if the media element briefly
        // returns to a buffering state after the Reveal button appeared.
        openingRequestedRef.current = true;
        setLockedVideoSrc(videoSrc);
        setCtaFadingOut(true);
        const attempt = ++playAttemptRef.current;
        video.muted = true;
        try {
            const playing = video.play();
            playAudioFromGesture();
            playing?.catch(() => {
                if (attempt === playAttemptRef.current) recoverPlaybackFailure();
            });
        } catch {
            recoverPlaybackFailure();
        }
    };

    const recoverPlaybackFailure = () => {
        if (completeTimeoutRef.current !== null) return;
        if (hasStartedRef.current) {
            finishWithoutVideo();
            return;
        }
        playAttemptRef.current += 1;
        openingRequestedRef.current = false;
        cancelFirstFrameCallback();
        videoRef.current?.pause();
        getAudioElement()?.pause();
        setIsPlaying(false);
        setIsBuffering(false);
        setCtaFadingOut(false);
        setReadyVideoSrc(null);
        setFailedVideoSrc(videoSrc);
    };

    const handleVideoError = () => {
        if (!mediaUrl) return;
        setReadyVideoSrc(null);
        setFailedVideoSrc(videoSrc);
        if (openingRequestedRef.current) recoverPlaybackFailure();
    };

    const retryOpening = () => {
        if (!videoSrc.trim()) {
            handleSkip();
            return;
        }
        setFailedVideoSrc(null);
        setReadyVideoSrc(null);
        setDownloadAttempt((attempt) => attempt + 1);
    };

    const handleSkip = () => {
        if (!openingRequestedRef.current) playAudioFromGesture();
        finishWithoutVideo();
    };

    function cancelFirstFrameCallback() {
        if (firstFrameCallbackRef.current === null) return;
        videoRef.current?.cancelVideoFrameCallback?.(firstFrameCallbackRef.current);
        firstFrameCallbackRef.current = null;
    }

    const handleVideoPlay = () => {
        const video = videoRef.current;
        if (!video || !openingRequestedRef.current || completeTimeoutRef.current !== null) {
            video?.pause();
            return;
        }
        const attempt = playAttemptRef.current;
        const beginPlayback = () => {
            firstFrameCallbackRef.current = null;
            if (attempt !== playAttemptRef.current || completeTimeoutRef.current !== null || video.paused) return;
            setIsPlaying(true);
            setIsBuffering(false);
            startInvitation();
        };
        if (!hasStartedRef.current && typeof video.requestVideoFrameCallback === 'function') {
            // Start the invitation and music only once video frames are actually
            // presented, rather than when the media element merely starts its clock.
            cancelFirstFrameCallback();
            firstFrameCallbackRef.current = video.requestVideoFrameCallback(beginPlayback);
        } else {
            beginPlayback();
        }
    };

    function completeSkipRevealAfterFade() {
        if (skipRevealTransitionStartedRef.current) return;
        skipRevealTransitionStartedRef.current = true;
        videoRef.current?.pause();
        onSkipRevealProgress?.(1);
        completeTimeoutRef.current = window.setTimeout(() => {
            setOpeningComplete(true);
            onHeroComplete();
        }, 80);
    }

    function completeHeroAfterRevealSettles() {
        if (completeTimeoutRef.current !== null || skipRevealTransitionStartedRef.current) return;
        if (skipRevealImage) {
            completeSkipRevealAfterFade();
            return;
        }
        setRevealImageOpacity(1);
        setIsCompleting(true);
        completeTimeoutRef.current = window.setTimeout(() => {
            setOpeningComplete(true);
            setIsPlaying(false);
            onHeroComplete();
        }, 450);
    }
    const checkTime = () => {
        if (videoRef.current && isPlaying && completeTimeoutRef.current === null) {
            const time = videoRef.current.currentTime;
            const duration = videoRef.current.duration;

            if (skipRevealImage) {
                const progress = getOpeningRevealCrossfadeProgress(time, duration);
                onSkipRevealProgress?.(progress);
                if (progress >= 1 || (Number.isFinite(duration) && duration > 0 && duration - time <= 0.02)) {
                    completeHeroAfterRevealSettles();
                }
                return;
            }

            const progress = getOpeningRevealCrossfadeProgress(time, duration);
            setRevealImageOpacity(progress);
            if (progress > 0 && !revealedRef.current) {
                revealedRef.current = true;
                onGaneshaReveal();
            }
        }
    };

    const checkAnimationTime = useEffectEvent(checkTime);
    const recoverStalledVideo = useEffectEvent(recoverPlaybackFailure);

    useEffect(() => {
        if (!ctaFadingOut || openingComplete) return;
        let lastTime = videoRef.current?.currentTime ?? 0;
        let lastProgress = Date.now();
        const startedAt = Date.now();
        const timer = window.setInterval(() => {
            if (completeTimeoutRef.current !== null) {
                window.clearInterval(timer);
                return;
            }
            if (!hasStartedRef.current && Date.now() - startedAt >= 8000) {
                recoverStalledVideo();
                return;
            }
            const time = videoRef.current?.currentTime ?? 0;
            if (time !== lastTime) {
                lastTime = time;
                lastProgress = Date.now();
            } else if (Date.now() - lastProgress >= 20000) {
                recoverStalledVideo();
            }
        }, 1000);
        return () => window.clearInterval(timer);
    }, [ctaFadingOut, openingComplete]);

    useEffect(() => {
        let animationFrame: number;

        const loop = () => {
            checkAnimationTime();
            animationFrame = requestAnimationFrame(loop);
        };

        if (isPlaying) {
            animationFrame = requestAnimationFrame(loop);
        }
        return () => cancelAnimationFrame(animationFrame);
    }, [isPlaying]);


    return (
        <div className={`hero-container ${isCompleting ? 'is-completing' : ''} ${previewMode ? 'hero-preview-mode' : ''}`}>
            {!previewMode && (
                <video
                    ref={videoRef}
                    playsInline
                    webkit-playsinline="true"
                    className="hero-video"
                    preload="auto"
                    poster={posterSrc}
                    src={mediaUrl}
                    onPlaying={handleVideoPlay}
                    onTimeUpdate={checkTime}
                    onCanPlay={handleVideoReady}
                    onCanPlayThrough={handleVideoReady}
                    onWaiting={() => {
                        if (!openingRequestedRef.current) setReadyVideoSrc(null);
                        else if (completeTimeoutRef.current === null) setIsBuffering(true);
                    }}
                    onError={handleVideoError}
                    onEnded={() => {
                        if (!skipRevealImage && !revealedRef.current) {
                            revealedRef.current = true;
                            onGaneshaReveal();
                        }
                        completeHeroAfterRevealSettles();
                    }}
                />
            )}

            {skipRevealImage && previewMode ? (
                <img
                    className="hero-reveal-image"
                    src={posterSrc}
                    alt="Opening reveal poster"
                    style={{ opacity: 1 }}
                />
            ) : !skipRevealImage && (
                <img
                    className="hero-reveal-image"
                    src={hero.revealImageSrc ? getOptimizedAssetPath(hero.revealImageSrc) : posterSrc}
                    alt={hero.revealImageAlt}
                    style={{ opacity: revealImageOpacity }}
                />
            )}

            {!previewMode && (
                <div
                    className={`video-loading-overlay ${hasPlayableFrames || isPlaying || videoUnavailable || openingComplete ? 'fade-out' : ''}`}
                    style={{ backgroundImage: `url(${JSON.stringify(posterSrc)})` }}
                />
            )}

            {!previewMode && !isPlaying && !openingComplete && !ctaFadingOut && (
                <div className={`hero-cta-overlay ${isVideoReady && !videoUnavailable ? 'hero-cta-ready' : ''}`} onClick={isVideoReady && !videoUnavailable ? handleTap : undefined}>
                    {videoUnavailable ? (
                        <button type="button" className="hero-btn" onClick={retryOpening}>{videoSrc.trim() ? 'Retry opening' : 'Open invitation'}</button>
                    ) : isVideoReady ? (
                        <button type="button" className="hero-btn">{hero.revealCtaText}</button>
                    ) : <span className="hero-loading-status" role="status">Loading opening…</span>}
                </div>
            )}

            {!previewMode && ctaFadingOut && !isPlaying && !openingComplete && !isCompleting && (
                <div className="hero-cta-overlay"><span className="hero-loading-status" role="status">Starting opening…</span></div>
            )}

            {!previewMode && isBuffering && isPlaying && !openingComplete && !isCompleting && (
                <div className="hero-cta-overlay"><span className="hero-loading-status" role="status">Buffering opening…</span></div>
            )}

            {!previewMode && !openingComplete && !isCompleting && (
                <button type="button" className="hero-skip-button" onClick={handleSkip}>Skip opening</button>
            )}

            {!previewMode && showScrollPrompt && <OpeningRevealScrollPrompt />}
        </div>
    );
}
