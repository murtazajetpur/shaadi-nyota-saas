import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SampleWeddingData, WeddingGuest } from '../data/sampleWeddingData';
import { phonePreviewDevices, type DevicePreviewData, type DevicePreviewMessage } from '../lib/localDevicePreview';
import './DashboardDevicePreview.css';

const maxWidth = Math.max(...phonePreviewDevices.map(device => device.width));
const maxHeight = Math.max(...phonePreviewDevices.map(device => device.height));

export default function DashboardDevicePreview({ data, guest, revision }: {
  data: SampleWeddingData;
  guest: WeddingGuest;
  revision: number;
}) {
  const [deviceId, setDeviceId] = useState<(typeof phonePreviewDevices)[number]['id']>('iphone-17');
  const [availableWidth, setAvailableWidth] = useState(maxWidth);
  const [viewport, setViewport] = useState<Extract<DevicePreviewMessage, { type: 'shaadi-device-preview-rendered' }> | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const device = phonePreviewDevices.find(option => option.id === deviceId)!;
  const scale = Math.min(1, availableWidth / maxWidth, 720 / maxHeight);
  const previewData = useMemo<DevicePreviewData>(() => ({
    type: 'shaadi-device-preview-data',
    data: { ...data, rsvp: { ...data.rsvp, guests: [guest] } },
    guest,
    revision,
  }), [data, guest, revision]);

  const sendPreview = useCallback(() => {
    frameRef.current?.contentWindow?.postMessage(previewData, window.location.origin);
  }, [previewData]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(([entry]) => setAvailableWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const receiveMessage = (event: MessageEvent<DevicePreviewMessage>) => {
      if (event.origin !== window.location.origin || event.source !== frameRef.current?.contentWindow) return;
      if (event.data?.type === 'shaadi-device-preview-ready') sendPreview();
      if (event.data?.type === 'shaadi-device-preview-rendered') setViewport(event.data);
    };
    window.addEventListener('message', receiveMessage);
    sendPreview();
    return () => window.removeEventListener('message', receiveMessage);
  }, [sendPreview]);

  return (
    <section className="device-preview" aria-label="Mobile wedding website preview">
      <fieldset className="device-preview-selector">
        <legend>Preview on a phone</legend>
        {phonePreviewDevices.map(option => (
          <label key={option.id} className={'device-preview-choice' + (option.id === deviceId ? ' selected' : '')}>
            <input type="radio" name="wedding-preview-device" value={option.id} checked={option.id === deviceId}
              onChange={() => setDeviceId(option.id)} />
            <span><strong>{option.name}</strong><small>{option.width} × {option.height} px</small></span>
          </label>
        ))}
      </fieldset>
      <p className="device-preview-help">Full-screen portrait simulation. Browser controls and display settings can vary on actual phones.</p>
      <div ref={stageRef} className="device-preview-stage">
        <div className="device-preview-phone" style={{ width: device.width * scale, height: device.height * scale }}>
          <iframe key={revision} ref={frameRef} src="/__device-preview.html" title={device.name + ' wedding invitation preview'}
            onLoad={sendPreview} sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            style={{ width: device.width, height: device.height, transform: 'scale(' + scale + ')' }} />
        </div>
      </div>
      <p className="device-preview-size" role="status">
        {viewport?.revision === revision && viewport.width === device.width && viewport.height === device.height
          ? 'Viewport ' + viewport.width + ' × ' + viewport.height + ' CSS px · ' + Math.round(scale * 100) + '% display scale'
          : 'Preparing ' + device.name + ' preview…'}
      </p>
    </section>
  );
}
