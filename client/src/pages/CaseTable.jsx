import { Link } from 'react-router-dom';
import { Badge, pct } from '../components/ui';

const label = (c) => c?.normalized?.fullName || c?.original?.name || c?.customerId || '—';

export default function CaseTable({ cases, basePath, showAssignee = false }) {
  return (
    <table className="w-full">
      <thead>
        <tr>{['Customer A', 'Customer B', 'Similarity', 'Reason codes', 'Status', ...(showAssignee ? ['Assigned to'] : [])].map((h) => <th key={h} className="table-th">{h}</th>)}</tr>
      </thead>
      <tbody>
        {cases.map((c) => (
          <tr key={c._id} className="border-t border-gray-100 hover:bg-gray-50">
            <td className="table-td">
              <Link className="text-navy-700 hover:underline" to={`${basePath}/${c._id}`}>{label(c.customerA)}</Link>
              <div className="text-xs text-gray-400">{c.customerA?.customerId} · {c.customerA?.sourceSystem}</div>
            </td>
            <td className="table-td">
              {label(c.customerB)}
              <div className="text-xs text-gray-400">{c.customerB?.customerId} · {c.customerB?.sourceSystem}</div>
            </td>
            <td className="table-td font-semibold">{pct(c.overallScore)}<span className="text-xs text-gray-400">/100</span></td>
            <td className="table-td text-xs">{(c.reasonCodes || []).slice(0, 3).join(', ')}</td>
            <td className="table-td"><Badge status={c.status} /></td>
            {showAssignee && <td className="table-td text-sm">{c.assignedTo?.name || <span className="text-amber-600">unassigned</span>}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
