import { useEffect, useMemo, useState } from 'react';
import { createAuthenticatedDataClient } from '../lib/supabaseClient';

const answers = [
  ['chatgpt','ChatGPT'],['claude','Claude'],['google','Google'],['instagram','Instagram'],['another-ai','Another AI assistant'],
  ['invitation','A wedding invitation'],['friend-family','Friend or family'],['vendor','Wedding vendor'],['other','Other'],['unknown','I don’t remember'],
];
export default function GrowthDiscovery({ wedding, token }: { wedding: string; token: string }) {
  const client = useMemo(() => createAuthenticatedDataClient(token),[token]);
  const [show,setShow] = useState(false);
  const [value,setValue] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void client?.rpc('growth_discovery',{target:wedding,response:null}).abortSignal(controller.signal).then(result => {
      if (!controller.signal.aborted && !result.error) setShow(result.data === null);
    });
    return () => controller.abort();
  },[client,wedding]);
  async function submit(answer: string) {
    if (!client || busy) return;
    setBusy(true);
    const result = await client.rpc('growth_discovery',{target:wedding,response:answer});
    setBusy(false);
    setError(Boolean(result.error));
    if (!result.error) setShow(false);
  }
  if (!show) return null;
  return <section className="manual-payment-card">
    <label>Where did you first hear about Shaadi Nyota? <span>(optional)</span>
      <select value={value} onChange={event => setValue(event.target.value)}>
        <option value="">Choose an answer</option>
        {answers.map(([code,label]) => <option key={code} value={code}>{label}</option>)}
      </select>
    </label>
    <div className="manual-payment-actions">
      <button type="button" className="dashboard-primary-btn secondary" disabled={!value || busy} onClick={() => void submit(value)}>Save answer</button>
      <button type="button" className="dashboard-primary-btn secondary" disabled={busy} onClick={() => void submit('skipped')}>Skip</button>
    </div>
    {error && <p role="alert">Could not save your answer. You can continue editing your wedding.</p>}
  </section>;
}
