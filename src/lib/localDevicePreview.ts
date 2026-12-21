import type { SampleWeddingData, WeddingGuest } from '../data/sampleWeddingData';

// Portrait CSS viewport reference sizes, in CSS pixels. Pixel 11 is estimated.
export const phonePreviewDevices = [
  { id: 'iphone-17', name: 'iPhone 17', width: 402, height: 874 },
  { id: 'pixel-11', name: 'Google Pixel 11', width: 412, height: 924 },
  { id: 'galaxy-s26', name: 'Samsung Galaxy S26', width: 360, height: 780 },
] as const;

export type DevicePreviewData = {
  type: 'shaadi-device-preview-data';
  data: SampleWeddingData;
  guest: WeddingGuest;
  revision: number;
};

export type DevicePreviewMessage =
  | { type: 'shaadi-device-preview-ready' }
  | { type: 'shaadi-device-preview-rendered'; width: number; height: number; revision: number };
