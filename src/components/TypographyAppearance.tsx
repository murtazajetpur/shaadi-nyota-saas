import { useState } from 'react';
import { headingFonts, detailsFonts, type SectionTypography } from '../data/weddingTypography';
import './WeddingTypographyFonts.css';
import './TypographyAppearance.css';

const presetTextColors = [
  { name: 'Black', hex: '#000000' },
  { name: 'White', hex: '#FFFFFF' },
  { name: 'Charcoal', hex: '#333333' },
  { name: 'Ivory', hex: '#FFF5E1' },
  { name: 'Red', hex: '#DC2626' },
  { name: 'Burgundy', hex: '#800020' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Purple', hex: '#7C3AED' },
  { name: 'Navy', hex: '#17365D' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Teal', hex: '#0D9488' },
  { name: 'Green', hex: '#15803D' },
  { name: 'Orange', hex: '#EA580C' },
  { name: 'Yellow', hex: '#FACC15' },
  { name: 'Gold', hex: '#B8860B' },
];

function FontPicker({ label, fonts, value, onChange }: {
  label: string;
  fonts: readonly string[];
  value?: string;
  onChange: (value: string | undefined) => void;
}) {
  return <label className="dashboard-field typography-font-field">
    <span>{label}</span>
    <select aria-label={label} value={value ?? ''} onChange={event => onChange(event.target.value || undefined)}>
      <option value="">Theme default</option>
      {fonts.map(font => <option key={font} value={font} style={{ fontFamily: font }}>{font}</option>)}
    </select>
    {value && <span className="typography-font-sample" style={{ fontFamily: value }}>A beautiful celebration</span>}
  </label>;
}

function ColorPicker({ label, value, defaultColor, onChange }: {
  label: string;
  value?: string;
  defaultColor: string;
  onChange: (value: string | undefined) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState(false);
  function chooseColor(color: string | undefined) {
    setEditing(null);
    setError(false);
    onChange(color);
  }
  function commit() {
    if (editing === null) return;
    const trimmed = editing.trim();
    if (!trimmed || trimmed.toLowerCase() === 'auto') {
      chooseColor(undefined);
      return;
    }
    if (/^#?[0-9a-f]{6}$/i.test(trimmed)) {
      chooseColor(`#${trimmed.replace(/^#/, '').toUpperCase()}`);
    } else setError(true);
  }
  return <div className="dashboard-field typography-color-field">
    <span>{label}</span>
    <div className="typography-color-controls">
      <input type="color" aria-label={`${label} picker`} value={value ?? defaultColor} onChange={event => chooseColor(event.target.value.toUpperCase())} />
      <input type="text" aria-label={`${label} hex code`} placeholder="Auto" value={editing ?? value ?? ''} onChange={event => {
        setEditing(event.target.value);
        setError(false);
      }} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} aria-invalid={error} maxLength={7} />
      <button type="button" className="typography-reset-color" onClick={() => chooseColor(undefined)}>Auto</button>
    </div>
    {error && <span className="typography-color-error">Enter a six-digit hex color, such as #A32D45.</span>}
    <div className="typography-preset-palette" role="group" aria-label={`${label} preset colors`}>
      <small>Quick colors</small>
      <div className="typography-preset-swatches">
        {presetTextColors.map(({ name, hex }) => (
          <button
            type="button"
            key={hex}
            className="typography-color-swatch"
            aria-label={`${name} (${hex})`}
            aria-pressed={value?.toUpperCase() === hex}
            title={`${name} · ${hex}`}
            onClick={() => chooseColor(hex)}
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </div>
  </div>;
}

export default function TypographyAppearance({ value, onChange, defaultColor = '#1A1A1A' }: {
  value: SectionTypography;
  onChange: (value: SectionTypography) => void;
  defaultColor?: string;
}) {
  const [resetKey, setResetKey] = useState(0);
  return <div className="typography-appearance">
    <div className="typography-controls-grid">
      <FontPicker label="Heading font" fonts={headingFonts} value={value.headingFont} onChange={font => onChange({ ...value, headingFont: font as SectionTypography['headingFont'] })} />
      <FontPicker label="Details font" fonts={detailsFonts} value={value.detailsFont} onChange={font => onChange({ ...value, detailsFont: font as SectionTypography['detailsFont'] })} />
      <ColorPicker key={`heading-${resetKey}`} label="Heading color" value={value.headingColor} defaultColor={defaultColor} onChange={color => onChange({ ...value, headingColor: color })} />
      <ColorPicker key={`details-${resetKey}`} label="Details color" value={value.detailsColor} defaultColor={defaultColor} onChange={color => onChange({ ...value, detailsColor: color })} />
    </div>
    <div className="typography-appearance-footer">
      <small>Save changes to apply this appearance to your invitation.</small>
      <button type="button" onClick={() => { setResetKey(key => key + 1); onChange({}); }}>Reset appearance</button>
    </div>
  </div>;
}
