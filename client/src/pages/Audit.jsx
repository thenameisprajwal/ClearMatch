import { useEffect, useState, Fragment } from 'react';
import { getAuditLogs } from '../services/auditService';
import { PageHeader, Spinner, Empty, ErrorBox, Pagination, errMsg, fmtDate } from '../components/ui';

const ACTIONS = [
  'CSV_UPLOADED', 'CUSTOMER_INGESTED', 'NORMALIZATION_COMPLETED', 'BLOCKING_COMPLETED', 'SCORING_COMPLETED',
  'CASE_AUTO_LINKED', 'CASE_AUTO_LINK_FAILED', 'CASE_APPROVED', 'CASE_REJECTED', 'CASE_ESCALATED',
  'IDENTITY_GROUP_CREATED', 'IDENTITY_GROUP_MERGED', 'CUSTOMER_LINKED', 'CUSTOMER_UNLINKED',
  'CASES_ASSIGNED', 'CASE_REASSIGNED', 'CASES_REBALANCED',
  'GOLDEN_RECORD_UPDATED', 'PIPELINE_STARTED', 'PIPELINE_COMPLETED', 'PIPELINE_FAILED',
];

export default function Audit() {
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ logs: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    setLoading(true);
    getAuditLogs({ action: action || undefined, page, limit: 30 })
      .then((r) => { setData({ logs: r.data.logs, pagination: r.data.pagination }); setError(''); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [action, page]);

  return (
    <div>
      <PageHeader title="Audit log" subtitle="Every upload, decision, link and unlink, newest first" />
      <ErrorBox message={error} />
      <div className="card p-4 mb-4">
        <label className="form-label">Action</label>
        <select className="form-input max-w-xs" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}>
          <option value="">All</option>{ACTIONS.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <div className="card">
        {loading ? <Spinner /> : data.logs.length === 0 ? <Empty title="No audit entries" /> : (
          <table className="w-full">
            <thead><tr>{['Time', 'Action', 'By', 'Reason', ''].map((h) => <th key={h} className="table-th">{h}</th>)}</tr></thead>
            <tbody>
              {data.logs.map((l) => (
                <Fragment key={l._id}>
                  <tr className="border-t border-gray-100">
                    <td className="table-td whitespace-nowrap">{fmtDate(l.createdAt)}</td>
                    <td className="table-td font-mono text-xs">{l.action}</td>
                    <td className="table-td">{l.actor?.name || l.actorName || 'System'}</td>
                    <td className="table-td">{l.reason || '—'}</td>
                    <td className="table-td text-right">
                      <button className="text-navy-700 text-xs hover:underline" onClick={() => setOpen(open === l._id ? null : l._id)}>
                        {open === l._id ? 'Hide' : 'Details'}
                      </button>
                    </td>
                  </tr>
                  {open === l._id && (
                    <tr className="bg-gray-50">
                      <td colSpan={5} className="px-4 py-3">
                        <pre className="text-xs whitespace-pre-wrap">{JSON.stringify({ previousState: l.previousState, newState: l.newState, metadata: l.metadata }, null, 2)}</pre>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>
    </div>
  );
}
