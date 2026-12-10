import { Loader2, Inbox, ChevronLeft, ChevronRight, Check, X } from 'lucide-react';

export const fmtDate = (d) => (d ? new Date(d).toLocaleString() : '—');
export const pct = (s) => (s === null || s === undefined ? '—' : Math.round(s * 100));
export const errMsg = (e, fallback = 'Something went wrong') =>
  e?.response?.data?.message || e?.message || fallback;

const BADGE_STYLES = {
  pending_review: 'bg-amber-100 text-amber-800',
  auto_linked: 'bg-blue-100 text-blue-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
  escalated: 'bg-purple-100 text-purple-800',
  complete: 'bg-green-100 text-green-800',
  failed: 'bg-red-100 text-red-800',
  active: 'bg-green-100 text-green-800',
  completed: 'bg-green-100 text-green-800',
  pending: 'bg-gray-100 text-gray-700',
  under_review: 'bg-amber-100 text-amber-800',
  disputed: 'bg-red-100 text-red-800',
  resolved: 'bg-green-100 text-green-800',
};

export function Badge({ status }) {
  const style = BADGE_STYLES[status] || 'bg-blue-100 text-blue-800'; // in-progress stages
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${style}`}>
      {String(status || '—').replace(/_/g, ' ')}
    </span>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-gray-500 text-sm">
      <Loader2 className="animate-spin" size={18} /> {label}
    </div>
  );
}

export function Empty({ title, hint }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500">
      <Inbox size={32} className="mb-2 text-gray-300" />
      <p className="font-medium text-gray-600">{title}</p>
      {hint && <p className="text-sm mt-1">{hint}</p>}
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-4 py-3 mb-4">{message}</div>;
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="flex items-start justify-between mb-6 gap-4">
      <div>
        <h1 className="page-header">{title}</h1>
        {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
      </div>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

export function Pagination({ pagination, onPage }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  const { page, totalPages, total } = pagination;
  return (
    <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-sm text-gray-600">
      <span>{total} total</span>
      <div className="flex items-center gap-2">
        <button className="btn-secondary !px-2 !py-1" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft size={16} />
        </button>
        <span>Page {page} of {totalPages}</span>
        <button className="btn-secondary !px-2 !py-1" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

export function StatCard({ label, value, hint }) {
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wider text-gray-500">{label}</p>
      <p className="text-2xl font-semibold text-navy-900 mt-1">{value ?? 0}</p>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

// ── Import batch helpers (shared by Import page and batch detail) ───────────────
export const STAGES = ['uploaded', 'validating', 'ingesting', 'normalizing', 'blocking', 'scoring', 'deciding', 'complete'];
export const isActiveBatch = (b) => b && b.status !== 'complete' && b.status !== 'failed';

export function StageStepper({ status }) {
  const failed = status === 'failed';
  const idx = STAGES.indexOf(status);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {STAGES.map((s, i) => {
          const done = !failed && idx >= i;
          const current = !failed && idx === i && s !== 'complete';
          return (
            <span
              key={s}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium ${
                done ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-500'
              } ${current ? 'ring-2 ring-blue-400' : ''}`}
            >
              {done && !current && <Check size={12} />}
              {current && <Loader2 size={12} className="animate-spin" />}
              {s}
            </span>
          );
        })}
        {failed && (
          <span className="flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-800">
            <X size={12} /> failed
          </span>
        )}
      </div>
      {!failed && idx >= 0 && (
        <p className="text-xs text-gray-400 mt-2">Stage {idx + 1} of {STAGES.length} (reported by the server)</p>
      )}
    </div>
  );
}

export function BatchCounters({ batch }) {
  const items = [
    ['Total rows', batch.totalRows],
    ['Successful', batch.successRows],
    ['Failed', batch.failedRows],
    ['Skipped (existing)', batch.skippedRows],
    ['Candidate pairs', batch.candidatePairs],
    ['Auto-linked', batch.autoLinked],
    ['For review', batch.casesForReview],
    ['Rejected pairs', batch.rejectedPairs],
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {items.map(([label, value]) => (
        <div key={label} className="bg-gray-50 rounded-lg p-3">
          <p className="text-xs text-gray-500">{label}</p>
          <p className="text-lg font-semibold">{value ?? 0}</p>
        </div>
      ))}
    </div>
  );
}
