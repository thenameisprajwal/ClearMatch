import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { CheckCircle, XCircle, ArrowUpCircle } from 'lucide-react';
import { getDuplicate } from '../services/duplicateService';
import { submitDecision } from '../services/reviewService';
import { PageHeader, Spinner, ErrorBox, Badge, errMsg, pct, fmtDate } from '../components/ui';

const addr = (c) => [c?.normalized?.addressLine, c?.normalized?.city, c?.normalized?.state, c?.normalized?.pincode].filter(Boolean).join(', ');

const FIELDS = [
  { key: 'name', label: 'Name', orig: (c) => c.original?.name, norm: (c) => c.normalized?.fullName },
  { key: 'dob', label: 'Date of birth', orig: (c) => c.original?.dob, norm: (c) => c.normalized?.dob },
  { key: 'phone', label: 'Phone', orig: (c) => c.original?.phone, norm: (c) => c.normalized?.phone },
  { key: 'email', label: 'Email', orig: (c) => c.original?.email, norm: (c) => c.normalized?.email },
  { key: 'address', label: 'Address', orig: (c) => c.original?.address, norm: addr },
  { key: 'ucic', label: 'UCIC', orig: (c) => c.original?.ucic, norm: (c) => c.ucic },
];

// Derive the display state of one field from what the server stored.
function fieldState(fs, key) {
  if (!fs || fs.score === null || fs.score === undefined) return 'missing';
  if (fs.contradiction) return 'conflict';
  // Names: only a near-exact name is a "Match". 0.80-0.95 (initials, spelling variants) is "Similar".
  if (key === 'name' && fs.score >= 0.8 && fs.score < 0.95) return 'similar';
  if (fs.score >= 0.8) return 'match';
  if (fs.score <= 0.3) return 'different';
  return 'partial';
}
const STATE_STYLE = {
  match: ['bg-green-50', 'text-green-700', 'Match'],
  similar: ['bg-blue-50', 'text-blue-700', 'Similar'],
  partial: ['bg-yellow-50', 'text-yellow-700', 'Partial'],
  different: ['bg-red-50', 'text-red-700', 'Different'],
  conflict: ['bg-red-100', 'text-red-800', 'Conflict'],
  missing: ['bg-gray-50', 'text-gray-500', 'Unavailable'],
};

function Cell({ c, f }) {
  const o = f.orig(c);
  const n = f.norm(c);
  return (
    <td className="table-td">
      <div>{o || <span className="text-gray-400">missing</span>}</div>
      {n && n !== o && <div className="text-xs text-gray-400">normalized: {n}</div>}
      {f.key === 'ucic' && c.ucic && (
        <div className="text-xs text-gray-400">{c.ucicVerification?.isVerified ? 'verified' : 'not verified'}</div>
      )}
    </td>
  );
}

export default function CaseDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const base = location.pathname.startsWith('/reviews') ? '/reviews' : '/duplicates';
  const { user } = useSelector((s) => s.auth);
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getDuplicate(id).then((r) => setC(r.data.case)).catch((e) => setError(errMsg(e)));
  }, [id]);

  const canDecide = ['Admin', 'Reviewer'].includes(user?.role) && c && ['pending_review', 'escalated'].includes(c.status);

  const decide = async (decision) => {
    setBusy(true);
    setError('');
    try {
      await submitDecision(c._id, { decision, comment: comment || undefined });
      toast.success(`Case ${decision}`);
      if (decision === 'escalated' && user?.role === 'Admin') {
        const r = await getDuplicate(id);
        setC(r.data.case);
      } else {
        navigate('/reviews');
      }
    } catch (e) {
      // Server leaves the case unchanged if linking fails, so just show why.
      setError([errMsg(e), e.response?.data?.detail].filter(Boolean).join(' — '));
    } finally {
      setBusy(false);
    }
  };

  if (!c && error) return <ErrorBox message={error} />;
  if (!c) return <Spinner />;

  const A = c.customerA;
  const B = c.customerB;

  return (
    <div>
      <PageHeader title="Compare records" subtitle={<Link to={base} className="text-navy-700 hover:underline">Back to list</Link>}>
        <Badge status={c.status} />
      </PageHeader>
      <ErrorBox message={error} />

      <div className="card p-4 mb-4 flex items-center gap-6">
        <div>
          <p className="text-xs text-gray-500">Similarity score</p>
          <p className="text-3xl font-semibold">{pct(c.overallScore)}<span className="text-base text-gray-400">/100</span></p>
        </div>
        <p className="text-sm text-gray-500 max-w-md">
          This is a similarity score, <b>not a probability</b> that the two records are the same person. Decide from the evidence below.
        </p>
        <div className="flex flex-wrap gap-1 ml-auto">
          {(c.reasonCodes || []).map((r) => <span key={r} className="px-2 py-0.5 rounded bg-navy-50 text-navy-700 text-xs font-mono">{r}</span>)}
        </div>
      </div>

      <div className="card mb-4">
        <table className="w-full">
          <thead>
            <tr>
              <th className="table-th">Field</th>
              <th className="table-th">Customer A: {A.customerId} ({A.sourceSystem})</th>
              <th className="table-th">Customer B: {B.customerId} ({B.sourceSystem})</th>
              <th className="table-th">Result</th>
            </tr>
          </thead>
          <tbody>
            {FIELDS.map((f) => {
              const fs = c.fieldScores?.[f.key];
              const st = fieldState(fs, f.key);
              const [bg, text, name] = STATE_STYLE[st];
              return (
                <tr key={f.key} className={`border-t border-gray-100 ${bg}`}>
                  <td className="table-td font-medium">{f.label}</td>
                  <Cell c={A} f={f} />
                  <Cell c={B} f={f} />
                  <td className="table-td">
                    <span className={`font-medium ${text}`}>{name}{fs?.score != null ? ` · ${pct(fs.score)}` : ''}</span>
                    {fs?.explanation && <div className="text-xs text-gray-500">{fs.explanation}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        {[['Matching evidence', c.matchingEvidence, 'text-green-700'], ['Conflicting evidence', c.conflictingEvidence, 'text-red-700'], ['Unavailable evidence', c.unavailableEvidence, 'text-gray-600']].map(([title, list, color]) => (
          <div key={title} className="card p-4">
            <h3 className={`font-semibold text-sm mb-2 ${color}`}>{title}</h3>
            {list?.length ? <ul className="text-sm list-disc pl-4 space-y-1">{list.map((e, i) => <li key={i}>{e}</li>)}</ul> : <p className="text-sm text-gray-400">None</p>}
          </div>
        ))}
      </div>

      <div className="card mb-4">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold text-sm">How the score was built</div>
        <table className="w-full">
          <thead><tr><th className="table-th">Field</th><th className="table-th">Weight</th><th className="table-th">Field score</th><th className="table-th">Contribution</th></tr></thead>
          <tbody>
            {FIELDS.map((f) => {
              const w = c.weights?.[f.key];
              const s = c.fieldScores?.[f.key]?.score;
              const contrib = c.contributions?.[f.key];
              return (
                <tr key={f.key} className="border-t border-gray-100">
                  <td className="table-td">{f.label}</td>
                  <td className="table-td">{w != null ? `${Math.round(w * 100)}%` : '—'}</td>
                  <td className="table-td">{s != null ? pct(s) : 'unavailable'}</td>
                  <td className="table-td">{contrib != null ? (contrib * 100).toFixed(1) : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="text-xs text-gray-400 px-4 py-2">Missing fields are left out rather than counted as a mismatch. Phone/email mismatches count for less than other mismatches.</p>
      </div>

      {c.assignedTo && ['pending_review', 'escalated'].includes(c.status) && (
        <div className="card p-3 mb-4 text-sm text-gray-600">
          Assigned to <b>{c.assignedTo.name}</b>{c.assignedTo._id === user?.id ? ' (you)' : ''}.
          {c.status === 'escalated' ? ' Escalated for a second look.' : ''}
        </div>
      )}
      {c.reviewedBy && (
        <div className="card p-4 mb-4 text-sm">
          Decided by <b>{c.reviewedBy.name}</b> on {fmtDate(c.reviewedAt)}{c.reviewerComment ? `: “${c.reviewerComment}”` : ''}
          {c.identityGroupId && <> · <Link className="text-navy-700 hover:underline" to={`/identities/${c.identityGroupId._id}`}>{c.identityGroupId.groupId}</Link></>}
        </div>
      )}
      {!c.reviewedBy && c.identityGroupId && (
        <div className="card p-4 mb-4 text-sm">
          Linked automatically into <Link className="text-navy-700 hover:underline" to={`/identities/${c.identityGroupId._id}`}>{c.identityGroupId.groupId}</Link>
        </div>
      )}

      {canDecide && (
        <div className="card p-4">
          <label className="form-label">Comment (optional)</label>
          <textarea className="form-input mb-3" rows={2} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
          <div className="flex gap-3">
            <button className="btn-primary flex items-center gap-2" disabled={busy} onClick={() => decide('approved')}><CheckCircle size={16} /> Approve match</button>
            <button className="btn-danger flex items-center gap-2" disabled={busy} onClick={() => decide('rejected')}><XCircle size={16} /> Reject match</button>
            {c.status === 'pending_review' && (
              <button className="btn-warning flex items-center gap-2" disabled={busy} onClick={() => decide('escalated')}><ArrowUpCircle size={16} /> Escalate</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
