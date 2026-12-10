import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getDuplicates } from '../services/duplicateService';
import { PageHeader, Spinner, Empty, ErrorBox, Pagination, errMsg } from '../components/ui';
import CaseTable from './CaseTable';

const STATUSES = ['', 'pending_review', 'auto_linked', 'approved', 'rejected', 'escalated'];

export default function Duplicates() {
  const [params] = useSearchParams();
  const importBatchId = params.get('importBatchId') || undefined;
  const [status, setStatus] = useState('');
  const [sortBy, setSortBy] = useState('score');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ cases: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    getDuplicates({ status: status || undefined, importBatchId, sortBy, page, limit: 25 })
      .then((r) => { setData({ cases: r.data.cases, pagination: r.data.pagination }); setError(''); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [status, sortBy, page, importBatchId]);

  return (
    <div>
      <PageHeader title="Duplicate cases" subtitle={importBatchId ? 'Filtered to one import batch' : 'Every candidate pair the pipeline compared, with its outcome'} />
      <ErrorBox message={error} />
      <div className="card p-4 mb-4 flex gap-4 items-end">
        <div>
          <label className="form-label">Status</label>
          <select className="form-input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            {STATUSES.map((s) => <option key={s} value={s}>{s ? s.replace('_', ' ') : 'All'}</option>)}
          </select>
        </div>
        <div>
          <label className="form-label">Sort</label>
          <select className="form-input" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="score">Highest similarity</option><option value="date">Newest</option>
          </select>
        </div>
      </div>
      <div className="card">
        {loading ? <Spinner /> : data.cases.length === 0 ? (
          <Empty title="No duplicate cases" hint="Cases are created when an import finds candidate pairs." />
        ) : <CaseTable cases={data.cases} basePath="/duplicates" />}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>
    </div>
  );
}
