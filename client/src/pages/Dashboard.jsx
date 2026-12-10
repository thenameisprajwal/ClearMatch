import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { getDashboardStats } from '../services/dashboardService';
import { PageHeader, StatCard, Spinner, ErrorBox, Empty, Badge, errMsg, fmtDate } from '../components/ui';

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getDashboardStats()
      .then((r) => setStats(r.data.stats))
      .catch((e) => setError(errMsg(e)));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!stats) return <Spinner />;

  const dc = stats.duplicateCases;
  const caseData = [
    { name: 'Pending review', value: dc.pendingReview },
    { name: 'Auto-linked', value: dc.autoLinked },
    { name: 'Approved', value: dc.approved },
    { name: 'Rejected', value: dc.rejected },
  ];
  const batchData = Object.entries(stats.batches.byStatus || {}).map(([name, value]) => ({ name, value }));
  const groups = stats.identityGroups.total;

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Live figures from the ClearMatch database" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Customer records" value={stats.customers.total} />
        <StatCard label="Import batches" value={stats.batches.total} />
        <StatCard label="Identity groups" value={groups} />
        <StatCard label="Golden records" value={stats.goldenRecords.total} />
        <StatCard label="Pending review" value={dc.pendingReview} />
        <StatCard label="Auto-linked cases" value={dc.autoLinked} />
        <StatCard label="Approved cases" value={dc.approved} />
        <StatCard label="Rejected cases" value={dc.rejected} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-6">
        <div className="card p-4">
          <h2 className="font-semibold mb-3">Duplicate cases by status</h2>
          {dc.total === 0 ? <Empty title="No duplicate cases yet" hint="Upload a CSV to start matching." /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={caseData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" fill="#1e3a8a" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
        <div className="card p-4">
          <h2 className="font-semibold mb-3">Import batches by status</h2>
          {batchData.length === 0 ? <Empty title="No imports yet" /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={batchData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" fill="#6366f1" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="card">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold">Recent imports</div>
        {stats.recentBatches.length === 0 ? <Empty title="No imports yet" /> : (
          <table className="w-full">
            <thead><tr><th className="table-th">File</th><th className="table-th">Source</th><th className="table-th">Status</th><th className="table-th">Uploaded</th></tr></thead>
            <tbody>
              {stats.recentBatches.map((b) => (
                <tr key={b._id} className="border-t border-gray-100">
                  <td className="table-td"><Link className="text-navy-700 hover:underline" to={`/import/${b._id}`}>{b.filename}</Link></td>
                  <td className="table-td">{b.sourceSystem}</td>
                  <td className="table-td"><Badge status={b.status} /></td>
                  <td className="table-td">{fmtDate(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
