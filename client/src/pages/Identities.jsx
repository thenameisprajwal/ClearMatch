import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getIdentities } from '../services/identityService';
import { PageHeader, Spinner, Empty, ErrorBox, Pagination, Badge, errMsg, fmtDate } from '../components/ui';

export default function Identities() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ groups: [], pagination: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    getIdentities({ page, limit: 20 })
      .then((r) => { setData({ groups: r.data.groups, pagination: r.data.pagination }); setError(''); })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false));
  }, [page]);

  return (
    <div>
      <PageHeader title="Identity groups" subtitle="Each group is one real-world person. Original records are never merged or deleted." />
      <ErrorBox message={error} />
      <div className="card">
        {loading ? <Spinner /> : data.groups.length === 0 ? (
          <Empty title="No identity groups yet" hint="Groups appear after an auto-link or an approved review." />
        ) : (
          <table className="w-full">
            <thead><tr>{['Group', 'Members', 'Status', 'Created', 'Last updated'].map((h) => <th key={h} className="table-th">{h}</th>)}</tr></thead>
            <tbody>
              {data.groups.map((g) => (
                <tr key={g._id} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="table-td"><Link className="text-navy-700 hover:underline font-medium" to={`/identities/${g._id}`}>{g.groupId}</Link></td>
                  <td className="table-td">{g.customerIds?.length || 0}</td>
                  <td className="table-td"><Badge status={g.status} /></td>
                  <td className="table-td">{fmtDate(g.createdAt)}</td>
                  <td className="table-td">{fmtDate(g.updatedAt)}</td>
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
