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
    const videoSrc = enableResponsiveVideo ? responsiveVideoSrc : resolveAssetPath(hero.videoSrc);
    const posterSrc = getOpeningRevealPosterSrc(videoSrc, hero.posterSrc);
    const [isPlaying, setIsPlaying] = useState(false);
    const [ctaFadingOut, setCtaFadingOut] = useState(false);
    const [isVideoReady, setIsVideoReady] = useState(previewMode);
    const [videoUnavailable, setVideoUnavailable] = useState(!videoSrc.trim());
    const [openingComplete, setOpeningComplete] = useState(false);
    const skipRevealImage = hero.skipRevealImage === true;
    const [revealImageOpacity, setRevealImageOpacity] = useState(previewMode && !skipRevealImage ? 1 : 0);
    const [isCompleting, setIsCompleting] = useState(false);
    const revealedRef = useRef(false);
    const completeTimeoutRef = useRef<number | null>(null);
    const skipRevealTransitionStartedRef = useRef(false);
    const hasStartedRef = useRef(false);
    const openingRequestedRef = useRef(false);


    const getAudioElement = () => {
        if (audioElementId) {
            return document.getElementById(audioElementId) as HTMLAudioElement | null;
        }
        return document.querySelector('audio') as HTMLAudioElement | null;
    };
    const handleVideoReady = () => {
        setIsVideoReady(true);
    };

    useEffect(() => {
        if (skipRevealImage || !hero.revealImageSrc) return;
        const revealImage = new Image();
        revealImage.src = getOptimizedAssetPath(hero.revealImageSrc);
    }, [hero.revealImageSrc, skipRevealImage]);

    useEffect(() => {
        return () => {
            if (completeTimeoutRef.current !== null) {
                window.clearTimeout(completeTimeoutRef.current);
            }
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
        setVideoUnavailable(true);
        setIsVideoReady(true);
        setCtaFadingOut(true);
        setIsPlaying(false);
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
        openingRequestedRef.current = true;
        setCtaFadingOut(true);
        playAudioFromGesture();

        const video = videoRef.current;
        if (!video || videoUnavailable || video.error || !videoSrc.trim()) {
            finishWithoutVideo();
            return;
        }
        video.muted = true;
        try {
            const playing = video.play();
            if (playing) {
                playing.then(() => {
                    if (completeTimeoutRef.current === null) setIsPlaying(true);
                }).catch(finishWithoutVideo);
            } else {
                setIsPlaying(true);
            }
        } catch {
            finishWithoutVideo();
        }
    };

    const handleVideoError = () => {
        setVideoUnavailable(true);
        setIsVideoReady(true);
        if (openingRequestedRef.current) finishWithoutVideo();
    };

    const handleSkip = () => {
        if (!openingRequestedRef.current) playAudioFromGesture();
        finishWithoutVideo();
    };

    const handleVideoPlay = () => {
        if (completeTimeoutRef.current !== null) {
            videoRef.current?.pause();
            return;
        }
        startInvitation();
        const audio = getAudioElement();
        if (audio && audio.paused && !audio.muted) {
            if (!audio.getAttribute('src')) audio.setAttribute('src', audioSrc);
            audio.play().catch(() => { /* Music is optional. */ });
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
    const recoverStalledVideo = useEffectEvent(finishWithoutVideo);

    useEffect(() => {
        if (!ctaFadingOut || openingComplete) return;
        let lastTime = videoRef.current?.currentTime ?? 0;
        let lastProgress = Date.now();
        const timer = window.setInterval(() => {
            if (completeTimeoutRef.current !== null) {
                window.clearInterval(timer);
                return;
            }
            const time = videoRef.current?.currentTime ?? 0;
            if (time !== lastTime) {
                lastTime = time;
                lastProgress = Date.now();
            } else if (Date.now() - lastProgress >= 8000) {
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
                    src={videoSrc}
                    onPlay={handleVideoPlay}
                    onTimeUpdate={checkTime}
                    onCanPlay={handleVideoReady}
                    onLoadedData={handleVideoReady}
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
                    className={`video-loading-overlay ${isVideoReady || videoUnavailable ? 'fade-out' : ''}`}
                    style={{ backgroundImage: `url(${JSON.stringify(posterSrc)})` }}
                    onClick={handleTap}
                />
            )}

            {!previewMode && !isPlaying && !openingComplete && !ctaFadingOut && (
                <div className={`hero-cta-overlay ${ctaFadingOut ? 'fading-out' : ''}`} onClick={handleTap}>
                    <button className="hero-btn">{videoUnavailable ? 'Open invitation' : hero.revealCtaText}</button>
                </div>
            )}

            {!previewMode && !openingComplete && !isCompleting && (
                <button type="button" className="hero-skip-button" onClick={handleSkip}>Skip opening</button>
            )}

            {!previewMode && showScrollPrompt && <OpeningRevealScrollPrompt />}
        </div>
    );
}
