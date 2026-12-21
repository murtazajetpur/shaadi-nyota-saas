import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './device-preview.css';
import InviteExperience from './components/InviteExperience';
import { hasRsvpAccess } from './data/sampleWeddingData';
import type { DevicePreviewData, DevicePreviewMessage } from './lib/localDevicePreview';

export default function LocalDeviceFrame() {
  const [preview, setPreview] = useState<DevicePreviewData | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent<DevicePreviewData>) => {
      if (event.origin !== window.location.origin || event.source !== window.parent) return;
      if (event.data?.type === 'shaadi-device-preview-data') setPreview(event.data);
    };
    window.addEventListener('message', onMessage);
    window.parent.postMessage({ type: 'shaadi-device-preview-ready' } satisfies DevicePreviewMessage, window.location.origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (!preview) return;
    const report = () => {
      window.parent.postMessage({
        type: 'shaadi-device-preview-rendered',
        width: window.innerWidth,
        height: window.innerHeight,
        revision: preview.revision,
      } satisfies DevicePreviewMessage, window.location.origin);
    };
    report();
    window.addEventListener('resize', report);
    return () => window.removeEventListener('resize', report);
  }, [preview]);

  if (!preview) return <p role="status">Loading wedding preview…</p>;
  const guest = hasRsvpAccess(preview.data) ? preview.guest : undefined;
  return (
    <InviteExperience key={preview.revision} data={preview.data} guest={guest}
      visibleEvents={preview.data.events} personalizedInviteMode={Boolean(guest)}
      forceEventsVisible previewOnlyRsvp />
  );
}

if (window.parent !== window) {
  createRoot(document.getElementById('root')!).render(<LocalDeviceFrame />);
} else {
  createRoot(document.getElementById('root')!).render(<p>Open the wedding website preview from your dashboard.</p>);
}
