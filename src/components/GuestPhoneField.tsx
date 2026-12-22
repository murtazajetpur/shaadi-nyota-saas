import { useId, useMemo, useRef, useState } from 'react';
import { getCountries, getCountryCallingCode } from 'libphonenumber-js/mobile';
import { getGuestPhoneInput, isInternationalGuestPhone, validateGuestPhone, type GuestPhoneInput } from '../lib/guestPhone';
import './GuestPhoneField.css';

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countryAliases: Record<string, string> = { AE: 'UAE Dubai Abu Dhabi', GB: 'UK Britain', US: 'USA America' };
const countries = getCountries().map(country => ({
  country,
  name: countryNames.of(country) ?? country,
  code: getCountryCallingCode(country),
})).sort((a, b) => a.name.localeCompare(b.name));

export default function GuestPhoneField({ label, value, onChange, error, disabled, required }: {
  label: string;
  value: GuestPhoneInput;
  onChange: (value: GuestPhoneInput) => void;
  error?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const id = useId();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState('');
  const selected = countries.find(option => option.country === value.country)!;
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return countries.filter(option => `${option.name} ${option.country} +${option.code} ${countryAliases[option.country] ?? ''}`.toLowerCase().includes(query));
  }, [search]);

  function normalizeInternational(input: string) {
    if (isInternationalGuestPhone(input) && validateGuestPhone(input).canonicalPhone) {
      onChange(getGuestPhoneInput(input, value.country));
      return true;
    }
    return false;
  }

  return <div className="guest-phone-field">
    <label className="guest-phone-label" htmlFor={`${id}-phone`}>{label}</label>
    <div className="guest-phone-row">
      <details ref={detailsRef} className="guest-phone-country" onToggle={event => {
        if (event.currentTarget.open && disabled) event.currentTarget.open = false;
        else if (event.currentTarget.open) searchRef.current?.focus();
        else setSearch('');
      }} onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }} onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open = false;
          inputRef.current?.focus();
        }
      }}>
        <summary aria-label={`Country code: ${selected.name}, +${selected.code}`} aria-disabled={disabled} title={selected.name}>
          <span>{selected.country} +{selected.code}</span><span aria-hidden="true">▾</span>
        </summary>
        <div className="guest-phone-country-menu">
          <input ref={searchRef} type="search" aria-label="Search countries or calling codes" placeholder="Search country or code" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />
          <div className="guest-phone-country-list" aria-label="Countries">
            {filtered.map(option => <button type="button" key={option.country} aria-pressed={option.country === value.country} onClick={() => {
              onChange({ country: option.country, input: value.input });
              if (detailsRef.current) detailsRef.current.open = false;
              inputRef.current?.focus();
            }}><span>{option.name}</span><span>+{option.code}</span></button>)}
            {filtered.length === 0 && <p>No countries found.</p>}
          </div>
        </div>
      </details>
      <input ref={inputRef} id={`${id}-phone`} type="tel" inputMode="tel" autoComplete="tel" value={value.input} disabled={disabled}
        aria-required={required} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
        placeholder="Mobile number" onChange={event => onChange({ ...value, input: event.target.value })}
        onPaste={event => { if (normalizeInternational(event.clipboardData.getData('text'))) event.preventDefault(); }}
        onBlur={() => { normalizeInternational(value.input); }} />
    </div>
    {error && <p className="guest-phone-error" id={`${id}-error`} role="alert">{error}</p>}
  </div>;
}
