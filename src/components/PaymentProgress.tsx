import './PaymentProgress.css';

export default function PaymentProgress({ children, className = '' }: { children: string; className?: string }) {
  return <p className={`payment-progress ${className}`} role="status">{children}</p>;
}
