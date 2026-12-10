import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { getReviews } from '../services/reviewService';
import { PageHeader, Spinner, Empty, ErrorBox, Pagination, errMsg } from '../components/ui';
import CaseTable from './CaseTable';

export default function ReviewQueue() {
  const { user } = useSelector((s) => s.auth);
  const isAdmin = user?.role === 'Admin';
  const [status, setStatus] = useState('pending');
  const [scope, setScope] = useState(isAdmin ? 'all' : 'me');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ cases: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    getReviews({ status: status === 'escalated' ? 'escalated' : undefined, assignedTo: isAdmin && scope !== 'all' ? scope : undefined, page, limit: 25 })
      .then((r) => { setData({ cases: r.data.cases, pagination: r.data.pagination }); setError(''); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [status, page, scope]);

  return (
    <div>
      <PageHeader title="Review queue" subtitle={isAdmin ? 'Cases across all reviewers. Highest similarity first.' : 'Cases assigned to you. Highest similarity first.'} />
      <ErrorBox message={error} />
      <div className="flex gap-2 mb-4">
        {[['pending', 'Pending review'], ['escalated', 'Escalated']].map(([k, l]) => (
          <button key={k} onClick={() => { setStatus(k); setPage(1); }}
            className={status === k ? 'btn-primary' : 'btn-secondary'}>{l}</button>
        ))}
        {isAdmin && (
          <select className="form-input !w-auto ml-auto" value={scope} onChange={(e) => { setScope(e.target.value); setPage(1); }}>
            <option value="me">Assigned to me</option>
            <option value="all">All reviewers</option>
            <option value="unassigned">Unassigned</option>
          </select>
        )}
      </div>
      <div className="card">
        {loading ? <Spinner /> : data.cases.length === 0 ? (
          <Empty title="Nothing assigned to you" hint="Cases show up here once an Admin or Analyst assigns them to you." />
        ) : <CaseTable cases={data.cases} basePath="/reviews" showAssignee={isAdmin} />}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>
    </div>
  );
}
