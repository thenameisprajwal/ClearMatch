import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { getCustomers } from '../services/customerService';
import { PageHeader, Spinner, Empty, ErrorBox, Pagination, Badge, errMsg } from '../components/ui';

const SOURCES = ['Branch', 'Website', 'Mobile', 'LoanOrigination', 'Legacy', 'Manual'];
// The server builds a RegExp from the search text, so escape special characters.
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export default function Customers() {
  const [params] = useSearchParams();
  const importBatchId = params.get('importBatchId') || undefined;
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [source, setSource] = useState('');
  const [norm, setNorm] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ customers: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setLoading(true);
    getCustomers({
      page, limit: 25, importBatchId,
      sourceSystem: source || undefined,
      normalizationStatus: norm || undefined,
      search: debounced ? escapeRegex(debounced) : undefined,
    })
      .then((r) => { setData({ customers: r.data.customers, pagination: r.data.pagination }); setError(''); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [page, source, norm, debounced, importBatchId]);

  return (
    <div>
      <PageHeader title="Customers" subtitle={importBatchId ? 'Filtered to one import batch' : 'Original records from every source system'} />
      <ErrorBox message={error} />
      <div className="card p-4 mb-4 flex flex-wrap gap-3 items-end">
        <div className="flex-1 min-w-[220px]">
          <label className="form-label">Search (customer ID, name or email)</label>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-3 text-gray-400" />
            <input className="form-input pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="form-label">Source</label>
          <select className="form-input" value={source} onChange={(e) => { setSource(e.target.value); setPage(1); }}>
            <option value="">All</option>{SOURCES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <label className="form-label">Normalization</label>
          <select className="form-input" value={norm} onChange={(e) => { setNorm(e.target.value); setPage(1); }}>
            <option value="">All</option><option value="pending">pending</option><option value="completed">completed</option><option value="failed">failed</option>
          </select>
        </div>
      </div>

      <div className="card">
        {loading ? <Spinner /> : data.customers.length === 0 ? (
          <Empty title="No customers found" hint="Upload a CSV on the Import page, or change the filters." />
        ) : (
          <table className="w-full">
            <thead><tr>{['Customer ID', 'Source', 'Original name', 'Normalized name', 'Email', 'Phone', 'Normalization', 'Identity group'].map((h) => <th key={h} className="table-th">{h}</th>)}</tr></thead>
            <tbody>
              {data.customers.map((c) => (
                <tr key={c._id} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="table-td"><Link className="text-navy-700 hover:underline" to={`/customers/${c._id}`}>{c.customerId}</Link></td>
                  <td className="table-td">{c.sourceSystem}</td>
                  <td className="table-td">{c.original?.name || '—'}</td>
                  <td className="table-td text-gray-500">{c.normalized?.fullName || '—'}</td>
                  <td className="table-td">{c.normalized?.email || '—'}</td>
                  <td className="table-td">{c.normalized?.phone || '—'}</td>
                  <td className="table-td"><Badge status={c.normalizationStatus} /></td>
                  <td className="table-td">
                    {c.identityGroupId ? <Link className="text-navy-700 hover:underline" to={`/identities/${c.identityGroupId}`}>Linked</Link> : <span className="text-gray-400">None</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pagination pagination={data.pagination} onPage={setPage} />
      </div>
    </div>
  );
}
