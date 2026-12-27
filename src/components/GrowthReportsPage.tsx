import { useState, type FormEvent } from 'react';
import { growthCsv, type GrowthReport } from '../lib/growthReports';

const day = (offset = 0) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'})
  .format(new Date(Date.now() + offset * 86400000));

export default function GrowthReportsPage({ token }: { token: string }) {
  const [start,setStart] = useState(() => day(-6));
  const [end,setEnd] = useState(() => day());
  const [result,setResult] = useState<{ report: GrowthReport; range: string }>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const range = start + '–' + end;
  const report = result?.range === range ? result.report : undefined;

  async function load(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const response = await fetch('/api/growth-report?' + new URLSearchParams({start,end}), {
        cache:'no-store',headers:{authorization:'Bearer ' + token},
      });
      const output = await response.json();
      if (!response.ok) throw new Error(output.error ?? 'Could not load the report.');
      setResult({report:output,range});
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not load the report.');
    } finally { setBusy(false); }
  }
  function download(format: 'daily' | 'sources') {
    if (!report) return;
    const url = URL.createObjectURL(new Blob(['\ufeff',growthCsv(report,format)],{type:'text/csv;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'shaadi-nyota-' + format + '-' + start + '-' + end + '.csv';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
  }
  return <main className="create-wedding-page"><section className="create-wedding-card" style={{maxWidth:'70rem'}}>
    <p><a href="/admin">Back to Admin</a></p>
    <h1>Acquisition reports</h1>
    <p>Dates use India Standard Time. Net receipts are before fees and stay in their original currencies. Payment totals cover verified Paddle receipts.</p>
    <form onSubmit={load} className="create-wedding-form">
      <label>Start date (IST) <input type="date" required value={start} onChange={event => setStart(event.target.value)} /></label>
      <label>End date (IST) <input type="date" required min={start} value={end} onChange={event => setEnd(event.target.value)} /></label>
      <button type="submit" disabled={busy}>{busy ? 'Loading report…' : 'View report'}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {report && <>
      <p><button type="button" onClick={() => download('daily')}>Download Daily CSV</button>{' '}
        <button type="button" onClick={() => download('sources')}>Download Sources CSV</button></p>
      <h2>Weekly stages by measured source</h2>
      <div style={{overflowX:'auto'}}>
        <table><thead><tr><th scope="col">Week (IST)</th><th scope="col">First source</th><th scope="col">Campaign</th><th scope="col">Plan</th><th scope="col">Currency</th><th scope="col">Stage</th><th scope="col">Count</th><th scope="col">Net receipts</th></tr></thead>
          <tbody>{report.weekly.map((row,i) => <tr key={i}><td>{row.week}</td><td>{row.source}</td><td>{row.campaign}</td><td>{row.plan}</td><td>{row.currency}</td>
            <td>{row.event.replaceAll('_',' ')}</td><td>{row.count}</td><td>{row.net === null ? '' : (row.net / 100).toFixed(2)}</td></tr>)}</tbody></table>
      </div>
      {report.weekly.length === 0 && <p>No recorded activity in this date range.</p>}
      <h2>How paid customers heard about us</h2>
      <ul>{report.discovery.map(row => <li key={row.answer + ':' + row.consent}>{row.answer} · {row.consent} · {row.paid}</li>)}</ul>
    </>}
  </section></main>;
}
