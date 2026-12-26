import { getCountries } from 'libphonenumber-js/mobile';

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countries = getCountries().map(code => ({ code, name: countryNames.of(code) ?? code }))
  .sort((a, b) => a.name.localeCompare(b.name));

export default function BillingCountry({ country, disabled, onChange }: {
  country?: string | null; disabled: boolean; onChange: (country: string) => void;
}) {
  return (
    <div className="manual-payment-card">
      <label>
        Billing country{' '}
        <select value={country ?? ''} disabled={disabled} onChange={event => onChange(event.target.value)}>
          <option value="">Choose your billing country</option>
          {countries.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>
      <p className="dashboard-note">Choose the country you’ll enter in Paddle. If it changes, review the updated price here before opening checkout. Paddle shows the final total and any applicable sales tax before you pay.</p>
    </div>
  );
}
