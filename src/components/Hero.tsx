import { useState, useRef, useEffect, useEffectEvent } from 'react';
import './Hero.css';
import type { SampleWeddingData } from '../data/sampleWeddingData';
import { getOpeningRevealCrossfadeProgress } from '../data/openingReveal';
import { useOpeningRevealVideoSrc } from '../hooks/useOpeningRevealVideoSrc';
import OpeningRevealScrollPrompt from './OpeningRevealScrollPrompt';
import { getOptimizedAssetPath } from '../data/assetRegistry';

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
    const videoSrc = enableResponsiveVideo ? responsiveVideoSrc : hero.videoSrc;
    const [isPlaying, setIsPlaying] = useState(false);
    const [ctaFadingOut, setCtaFadingOut] = useState(false);
    const [isVideoReady, setIsVideoReady] = useState(previewMode);
    const skipRevealImage = hero.skipRevealImage === true;
    const [revealImageOpacity, setRevealImageOpacity] = useState(previewMode && !skipRevealImage ? 1 : 0);
    const [isCompleting, setIsCompleting] = useState(false);
    const revealedRef = useRef(false);
    const completeTimeoutRef = useRef<number | null>(null);
    const skipRevealTransitionStartedRef = useRef(false);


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

    const handleTap = () => {
        if (!isPlaying && !ctaFadingOut) {
            setCtaFadingOut(true);

            // 1. Play audio synchronously right here in the click handler
            // to prevent iOS Safari from blocking it. Do this irrespective of video state.
            const audioEl = getAudioElement();
            if (audioEl && audioEl.paused) {
                if (!audioEl.getAttribute('src')) {
                    audioEl.setAttribute('src', audioSrc);
                }
                if (!audioEl.muted) {
                    audioEl.volume = 0; // Let AudioPlayer handle the fade-in via triggerPlay
                    audioEl.play().catch(err => console.error("Audio synchronous play blocked:", err));
                }
            }

            // 2. Play video
            if (videoRef.current) {
                videoRef.current.muted = true;
                const playPromise = videoRef.current.play();

                if (playPromise !== undefined) {
                    playPromise.then(() => {
                        setIsPlaying(true);
                    }).catch(err => {
                        console.error("Video play failed or is buffering:", err);
                        // If it fails to play immediately (e.g. buffering), we still want to 
                        // register it as 'playing' so the UI progresses and video auto-recovers
                        setIsPlaying(true);
                    });
                } else {
                    setIsPlaying(true);
                }
            } else {
                // Fallback if video ref is missing for some reason
                setIsPlaying(true);
            }
        }
    };

    const hasStartedRef = useRef(false);

    const handleVideoPlay = () => {
        if (!hasStartedRef.current) {
            hasStartedRef.current = true;
            onHeroStart();
        }

        const audioEl = getAudioElement();
        if (audioEl && audioEl.paused && !audioEl.muted) {
            if (!audioEl.getAttribute('src')) {
                audioEl.setAttribute('src', audioSrc);
            }
            audioEl.play().catch(err => console.error("Audio play blocked on video play event:", err));
        }
    };

    function completeSkipRevealAfterFade() {
        if (skipRevealTransitionStartedRef.current) return;
        skipRevealTransitionStartedRef.current = true;
        videoRef.current?.pause();
        onSkipRevealProgress?.(1);
        completeTimeoutRef.current = window.setTimeout(() => {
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
            onHeroComplete();
        }, 450);
    }
    const checkTime = () => {
        if (videoRef.current && isPlaying) {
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
                    poster={getOptimizedAssetPath(hero.posterSrc)}
                    src={videoSrc}
                    onPlay={handleVideoPlay}
                    onTimeUpdate={checkTime}
                    onCanPlay={handleVideoReady}
                    onLoadedData={handleVideoReady}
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
                    src={getOptimizedAssetPath(hero.posterSrc)}
                    alt="Opening reveal poster"
                    style={{ opacity: 1 }}
                />
            ) : !skipRevealImage && (
                <img
                    className="hero-reveal-image"
                    src={getOptimizedAssetPath(hero.revealImageSrc)}
                    alt={hero.revealImageAlt}
                    style={{ opacity: revealImageOpacity }}
                />
            )}

            {!previewMode && (
                <div
                    className={`video-loading-overlay ${isVideoReady ? 'fade-out' : ''}`}
                    style={{ backgroundImage: `url('${hero.posterSrc}')` }}
                    onClick={handleTap}
                />
            )}

            {!previewMode && !isPlaying && (
                <div className={`hero-cta-overlay ${ctaFadingOut ? 'fading-out' : ''}`} onClick={handleTap}>
                    <button className="hero-btn">{hero.revealCtaText}</button>
                </div>
            )}

            {!previewMode && showScrollPrompt && <OpeningRevealScrollPrompt />}
        </div>
    );
}
