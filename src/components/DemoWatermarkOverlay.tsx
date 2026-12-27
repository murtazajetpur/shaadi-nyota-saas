import './DemoWatermarkOverlay.css';

export default function DemoWatermarkOverlay({ topCorner = false }: { topCorner?: boolean }) {
  return (
    <div className={topCorner ? "demo-watermark-overlay demo-watermark-top" : "demo-watermark-overlay"} aria-hidden="true">
      <div className="demo-watermark-pattern">
        {Array.from({ length: 36 }, (_, index) => (
          <span key={index}>SHAADI NYOTA DEMO</span>
        ))}
      </div>
      <div className="demo-watermark-badge">Demo Preview · Shaadi Nyota</div>
    </div>
  );
}
