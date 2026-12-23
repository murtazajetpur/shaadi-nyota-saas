import InvitationText from './InvitationText';
import { useState, useEffect, type CSSProperties } from 'react';
import './Section5.css';
import { typographyTextStyle } from '../data/weddingTypography';
import type { SampleWeddingData } from '../data/sampleWeddingData';
import { getOptimizedAssetPath } from '../data/assetRegistry';

interface Section5Props {
    closing: SampleWeddingData['closing'];
}

export default function Section5({ closing }: Section5Props) {
    const headingStyle = typographyTextStyle(closing.typography, 'heading');
    const detailsStyle = typographyTextStyle(closing.typography, 'details');
    const [currentIndex, setCurrentIndex] = useState(0);
    const galleryImages = closing.carouselImages.filter(Boolean).map(getOptimizedAssetPath).slice(0, 3);
    const backgroundImageSrc = getOptimizedAssetPath(closing.backgroundImageSrc);
    const sectionStyle = backgroundImageSrc
        ? ({ '--closing-background-image': 'url(' + JSON.stringify(backgroundImageSrc) + ')' } as CSSProperties)
        : undefined;
    const backgroundClassName = backgroundImageSrc ? ' has-custom-background' : '';
    const showGallery = closing.includePhotos && galleryImages.length > 0;
    const primaryImage = galleryImages[currentIndex] ?? '';

    useEffect(() => {
        if (!showGallery || galleryImages.length <= 1) return undefined;
        const timer = setInterval(() => {
            setCurrentIndex((prev) => (prev + 1) % galleryImages.length);
        }, 2500);
        return () => clearInterval(timer);
    }, [galleryImages.length, showGallery]);

    return (
        <section className={`section-wrapper section-5 closing-section${backgroundClassName} ${showGallery ? 'with-gallery' : 'simple-closing'}`} style={sectionStyle}>
            <div className="closing-section-content">
                <h2 className="closing-text closing-top" style={headingStyle}>{closing.closingLine}</h2>
                {closing.message && <p className="closing-message" style={detailsStyle}><InvitationText text={closing.message} /></p>}

                {showGallery && (
                    <div className="closing-circle-gallery">
                        {galleryImages.map((src, index) => (
                            <img
                                key={src}
                                src={src}
                                alt={`Memories ${index + 1}`}
                                className={`carousel-image ${index === currentIndex ? 'active' : ''}`}
                                loading="lazy"
                                decoding="async"
                            />
                        ))}
                    </div>
                )}

                {showGallery && galleryImages.length > 1 && (
                    <div className="closing-carousel-dots">
                        {galleryImages.map((src) => (
                            <i key={src} className={src === primaryImage ? 'active' : ''} />
                        ))}
                    </div>
                )}

                <h2 className="closing-text closing-bottom" style={headingStyle}>{closing.coupleDisplayName}</h2>
            </div>
        </section>
    );
}

