import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { Unlink } from 'lucide-react';
import { getIdentity, unlinkCustomer } from '../services/identityService';
import { PageHeader, Spinner, ErrorBox, Empty, Badge, errMsg, fmtDate } from '../components/ui';

const GOLDEN_FIELDS = [['name', 'Name'], ['dob', 'Date of birth'], ['phone', 'Phone'], ['email', 'Email'], ['address', 'Address'], ['ucic', 'UCIC']];

export default function IdentityDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useSelector((s) => s.auth);
  const canUnlink = ['Admin', 'Reviewer'].includes(user?.role);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [unlinking, setUnlinking] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getIdentity(id)
      .then((r) => { setData(r.data); setError(''); })
      .catch((e) => {
        // After the last unlink the server may remove the group.
        if (e.response?.status === 404 && data) { toast('This group no longer exists'); navigate('/identities'); }
        else setError(errMsg(e));
      });
  }, [id, data, navigate]);

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const confirmUnlink = async () => {
    setBusy(true);
    try {
      await unlinkCustomer(id, unlinking._id, reason);
      toast.success('Customer unlinked');
      setUnlinking(null);
      setReason('');
      load();
    } catch (e) {
      toast.error(errMsg(e, 'Unlink failed'));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;
  const { group, members, goldenRecord } = data;
  const memberById = Object.fromEntries(members.map((m) => [String(m._id), m]));

  return (
    <div>
      <PageHeader title={group.groupId} subtitle={<Link to="/identities" className="text-navy-700 hover:underline">Back to groups</Link>}>
        <Badge status={group.status} />
      </PageHeader>

      <div className="card mb-6">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold">Member records ({members.length})</div>
        {members.length === 0 ? <Empty title="No members" /> : (
          <table className="w-full">
            <thead><tr>{['Customer ID', 'Source', 'Name', 'DOB', 'Phone', 'Email', ''].map((h) => <th key={h} className="table-th">{h}</th>)}</tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m._id} className="border-t border-gray-100">
                  <td className="table-td"><Link className="text-navy-700 hover:underline" to={`/customers/${m._id}`}>{m.customerId}</Link></td>
                  <td className="table-td">{m.sourceSystem}</td>
                  <td className="table-td">{m.original?.name || '—'}</td>
                  <td className="table-td">{m.normalized?.dob || '—'}</td>
                  <td className="table-td">{m.normalized?.phone || '—'}</td>
                  <td className="table-td">{m.normalized?.email || '—'}</td>
                  <td className="table-td text-right">
                    {canUnlink && (
                      <button className="btn-secondary !py-1 flex items-center gap-1 ml-auto" onClick={() => setUnlinking(m)}>
                        <Unlink size={14} /> Unlink
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card mb-6">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold">Golden record</div>
        {!goldenRecord ? <Empty title="No golden record for this group" /> : (
          <>
            <table className="w-full">
              <thead><tr><th className="table-th">Field</th><th className="table-th">Selected value</th><th className="table-th">Source record</th></tr></thead>
              <tbody>
                {GOLDEN_FIELDS.map(([k, label]) => {
                  const f = goldenRecord[k];
                  const src = f?.sourceCustomerId ? memberById[String(f.sourceCustomerId)] : null;
                  return (
                    <tr key={k} className="border-t border-gray-100">
                      <td className="table-td font-medium">{label}</td>
                      <td className="table-td">{f?.value ? String(f.value) : <span className="text-gray-400">unavailable</span>}</td>
                      <td className="table-td text-gray-600">
                        {f?.sourceCustomerExternalId ? `${f.sourceCustomerExternalId}${src ? ` (${src.sourceSystem})` : ''}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-xs text-gray-400 px-4 py-2">Derived from the member records; the originals are not changed. Computed {fmtDate(goldenRecord.computedAt)}.</p>
          </>
        )}
      </div>

      <div className="card p-4 text-sm text-gray-600">
        Created {fmtDate(group.createdAt)} · Last updated {fmtDate(group.updatedAt)}
      </div>

      {unlinking && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="card p-6 w-full max-w-md">
            <h3 className="font-semibold mb-1">Unlink {unlinking.customerId}?</h3>
            <p className="text-sm text-gray-500 mb-4">The record stays in the system; it just leaves this group. The golden record is recalculated and the action is audited.</p>
            <label className="form-label">Reason (optional)</label>
            <textarea className="form-input mb-4" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setUnlinking(null)}>Cancel</button>
              <button className="btn-danger" disabled={busy} onClick={confirmUnlink}>{busy ? 'Unlinking…' : 'Unlink'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
