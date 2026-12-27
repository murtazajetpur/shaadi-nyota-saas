export type GrowthReport = {
  daily: { day: string; visits: number; demos: number; creates: number; signups: number; checkouts: number; new_paid: number; refunded: number }[];
  sources: { day: string; source: string; content_code: string; currency_code: string; sessions: number; new_paid: number; net: number | null }[];
  weekly: { week: string; source: string; campaign: string | null; plan: string | null; currency: string | null; event: string; count: number; net: number | null }[];
  discovery: { answer: string; consent: string; paid: number }[];
};

type Cell = string | number | null;
function csvCell(value: Cell) {
  if (value === null) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[\s]*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"','""') + '"';
}
function csv(rows: Cell[][]) {
  return rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export function growthCsv(report: GrowthReport, format: 'daily' | 'sources') {
  if (format === 'daily') return csv([
    ['Date','Buyer visits','Demo opens','Create clicks','Signups','Checkouts','New paid','Refunded'],
    ...report.daily.map(r => [r.day,r.visits,r.demos,r.creates,r.signups,r.checkouts,r.new_paid,r.refunded]),
  ]);
  return csv([
    ['Date','First source','Content code','Sessions','New paid','Currency','Net receipts','Notes'],
    ...report.sources.map(r => [r.day,r.source,r.content_code,r.sessions,r.new_paid,r.currency_code,r.net === null ? null : r.net / 100,'']),
  ]);
}
