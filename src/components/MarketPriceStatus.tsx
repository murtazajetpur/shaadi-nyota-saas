import PaymentProgress from './PaymentProgress';

export default function MarketPriceStatus({ failed, retry }: { failed: boolean; retry: () => void }) {
  if (!failed) return <PaymentProgress>Checking prices for your location…</PaymentProgress>;
  return <p role="status">Prices could not be loaded. <button type="button" onClick={retry}>Retry prices</button></p>;
}
