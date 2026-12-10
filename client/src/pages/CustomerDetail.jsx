import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getCustomer } from '../services/customerService';
import { PageHeader, Spinner, ErrorBox, Badge, errMsg, fmtDate } from '../components/ui';

export default function CustomerDetail() {
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getCustomer(id).then((r) => setC(r.data.customer)).catch((e) => setError(errMsg(e)));
  }, [id]);

  if (error) return <ErrorBox message={error} />;
  if (!c) return <Spinner />;

  const n = c.normalized || {};
  const o = c.original || {};
  const rows = [
    ['Name', o.name, n.fullName],
    ['Date of birth', o.dob, n.dob],
    ['Phone', o.phone, n.phone],
    ['Email', o.email, n.email],
    ['Address', o.address, [n.addressLine, n.city, n.state, n.pincode].filter(Boolean).join(', ')],
    ['UCIC', o.ucic, c.ucic],
  ];

  return (
    <div>
      <PageHeader title={`${c.customerId} (${c.sourceSystem})`} subtitle="Original source values are never overwritten; normalized values are stored separately.">
        <Badge status={c.normalizationStatus} />
      </PageHeader>
      <div className="card mb-6">
        <table className="w-full">
          <thead><tr><th className="table-th">Field</th><th className="table-th">Original (as uploaded)</th><th className="table-th">Normalized (for matching)</th></tr></thead>
          <tbody>
            {rows.map(([label, orig, norm]) => (
              <tr key={label} className="border-t border-gray-100">
                <td className="table-td font-medium">{label}</td>
                <td className="table-td">{orig || <span className="text-gray-400">missing</span>}</td>
                <td className="table-td text-gray-600">{norm || <span className="text-gray-400">missing</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card p-4 grid md:grid-cols-3 gap-4 text-sm">
        <div><p className="text-xs text-gray-500">UCIC verification</p>
          {c.ucicVerification?.isVerified ? `Verified (${c.ucicVerification.verificationSource})` : 'Not verified'}</div>
        <div><p className="text-xs text-gray-500">Import batch</p>
          {c.importBatchId ? <Link className="text-navy-700 hover:underline" to={`/import/${c.importBatchId._id}`}>{c.importBatchId.filename}</Link> : '—'}</div>
        <div><p className="text-xs text-gray-500">Identity group</p>
          {c.identityGroupId ? <Link className="text-navy-700 hover:underline" to={`/identities/${c.identityGroupId._id}`}>{c.identityGroupId.groupId}</Link> : 'Not linked'}</div>
        <div><p className="text-xs text-gray-500">Created</p>{fmtDate(c.createdAt)}</div>
      </div>
    </div>
  );
}
