import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Shuffle, Scale, UserPlus } from 'lucide-react';
import {
  getWorkload, getAssignable, runAutoAssign, runRebalance, reassignCases, assignCount,
} from '../services/assignmentService';
import { PageHeader, Spinner, Empty, ErrorBox, StatCard, Badge, errMsg, pct } from '../components/ui';

const label = (c) => c?.normalized?.fullName || c?.customerId || '—';

export default function Assignments() {
  const [load, setLoad] = useState(null);
  const [cases, setCases] = useState([]);
  const [filter, setFilter] = useState('unassigned');
  const [busy, setBusy] = useState(false);
  const [counts, setCounts] = useState({}); // reviewerId -> how many to assign
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [w, c] = await Promise.all([
        getWorkload(),
        getAssignable({ assignedTo: filter === 'all' ? undefined : filter }),
      ]);
      setLoad(w.data);
      setCases(c.data.cases);
      setError('');
    } catch (e) {
      setError(errMsg(e));
    }
  }, [filter]);

  useEffect(() => { refresh(); }, [refresh]);

  const act = async (fn, okMsg) => {
    setBusy(true);
    try {
      const r = await fn();
      toast.success(okMsg(r.data));
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  if (!load && !error) return <Spinner />;

  const reviewers = (load?.reviewers || []).filter((r) => r.role === 'Reviewer' && r.isActive);
  const seniors = (load?.reviewers || []).filter((r) => r.isActive && (r.role === 'Admin' || r.isSenior));
  const standard = reviewers.filter((r) => !r.isSenior);

  return (
    <div>
      <PageHeader title="Case assignment" subtitle="Imports leave pending cases unassigned. Give each reviewer a number of cases, or distribute them evenly. Related cases always stay with the same reviewer.">
        <button className="btn-primary flex items-center gap-2" disabled={busy}
          onClick={() => act(runAutoAssign, (d) => (d.reason === 'NO_ACTIVE_REVIEWERS' ? 'No active reviewer available' : `Assigned ${d.assigned} case(s)`))}>
          <Shuffle size={16} /> Distribute evenly
        </button>
        <button className="btn-secondary flex items-center gap-2" disabled={busy}
          onClick={() => act(runRebalance, (d) => (d.reason ? 'Need at least two active reviewers' : `Rebalanced: moved ${d.moved} case(s)`))}>
          <Scale size={16} /> Rebalance
        </button>
      </PageHeader>
      <ErrorBox message={error} />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <StatCard label="Unassigned pending" value={load?.unassignedPending} hint="Waiting for an owner" />
        <StatCard label="Unassigned escalated" value={load?.unassignedEscalated} hint="No senior available" />
        <StatCard label="Active reviewers" value={standard.length} hint="Receive pending cases" />
        <StatCard label="Senior pool" value={seniors.length} hint="Receive escalations" />
      </div>

      <div className="card mb-6 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>{['Reviewer', 'Role', 'Open pending', 'Open escalated', 'Decided', ''].map((h) => <th key={h} className="table-th">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(load?.reviewers || []).map((r) => (
              <tr key={r.id} className="border-t border-gray-100">
                <td className="table-td">{r.name}{!r.isActive && <span className="text-xs text-red-600"> (inactive)</span>}<div className="text-xs text-gray-400">{r.email}</div></td>
                <td className="table-td">{r.role}{r.isSenior ? ' · senior' : ''}</td>
                <td className="table-td font-semibold">{r.openPending}</td>
                <td className="table-td">{r.openEscalated}</td>
                <td className="table-td">{r.decided}</td>
                <td className="table-td">
                  {r.role === 'Reviewer' && !r.isSenior && r.isActive && (
                    <div className="flex items-center gap-2 justify-end">
                      <input type="number" min="1" max="500" placeholder="No."
                        className="form-input !py-1 !w-20 text-xs"
                        value={counts[r.id] ?? ''}
                        onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))} />
                      <button className="btn-secondary flex items-center gap-1 !py-1 text-xs"
                        disabled={busy || !(Number(counts[r.id]) >= 1)}
                        onClick={() => act(() => assignCount(r.id, Number(counts[r.id])),
                          (d) => (d.assigned === d.requested
                            ? `Assigned ${d.assigned} case(s) to ${r.name}`
                            : `Assigned ${d.assigned} of ${d.requested} to ${r.name} (related cases are kept together)`))}>
                        <UserPlus size={13} /> Assign
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex items-center gap-3 mb-3">
        <h2 className="font-semibold text-navy-900">Open cases</h2>
        <select className="form-input !w-auto" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="unassigned">Unassigned</option>
          <option value="all">All open</option>
          {reviewers.concat(seniors.filter((s) => s.role === 'Admin')).map((r) => <option key={r.id} value={r.id}>Owned by {r.name}</option>)}
        </select>
      </div>

      <div className="card overflow-x-auto">
        {cases.length === 0 ? <Empty title="No cases here" hint="Pending cases appear here after an import finishes." /> : (
          <table className="w-full">
            <thead>
              <tr>{['Customers', 'Similarity', 'Status', 'Owner', 'Move to'].map((h) => <th key={h} className="table-th">{h}</th>)}</tr>
            </thead>
            <tbody>
              {cases.map((c) => {
                const targets = c.status === 'escalated' ? seniors : reviewers;
                return (
                  <tr key={c._id} className="border-t border-gray-100">
                    <td className="table-td">{label(c.customerA)} ↔ {label(c.customerB)}
                      <div className="text-xs text-gray-400"><Link className="hover:underline" to={`/duplicates/${c._id}`}>{c.customerA?.customerId} / {c.customerB?.customerId}</Link></div>
                    </td>
                    <td className="table-td font-semibold">{pct(c.overallScore)}</td>
                    <td className="table-td"><Badge status={c.status} /></td>
                    <td className="table-td">{c.assignedTo?.name || <span className="text-amber-600">unassigned</span>}</td>
                    <td className="table-td">
                      <select className="form-input !py-1 !w-auto" value="" disabled={busy}
                        onChange={(e) => e.target.value && act(() => reassignCases([c._id], e.target.value),
                          (d) => `Moved ${d.moved} case(s)${d.expandedForRelatedCases ? ` (incl. ${d.expandedForRelatedCases} related)` : ''}`)}>
                        <option value="">Choose…</option>
                        {targets.filter((t) => t.id !== c.assignedTo?._id).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
