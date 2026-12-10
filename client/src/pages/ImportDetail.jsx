import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getImportStatus } from '../services/importService';
import { PageHeader, Badge, Spinner, ErrorBox, Empty, StageStepper, BatchCounters, isActiveBatch, errMsg, fmtDate } from '../components/ui';

export default function ImportDetail() {
  const { id } = useParams();
  const [batch, setBatch] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let timer;
    let cancelled = false;
    const tick = async () => {
      try {
        const r = await getImportStatus(id);
        if (cancelled) return;
        setBatch(r.data.batch);
        if (isActiveBatch(r.data.batch)) timer = setTimeout(tick, 1500);
      } catch (e) {
        if (!cancelled) setError(errMsg(e));
      }
    };
    tick();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id]);

  if (error) return <ErrorBox message={error} />;
  if (!batch) return <Spinner />;

  return (
    <div>
      <PageHeader title={batch.filename} subtitle={`Batch ${batch._id}`}>
        <Badge status={batch.status} />
      </PageHeader>

      <div className="card p-6 mb-6">
        <StageStepper status={batch.status} />
        <div className="grid md:grid-cols-4 gap-3 text-sm my-4">
          <div><p className="text-gray-500 text-xs">Source system</p>{batch.sourceSystem}</div>
          <div><p className="text-gray-500 text-xs">Uploaded by</p>{batch.uploadedBy?.name || '—'}</div>
          <div><p className="text-gray-500 text-xs">Uploaded</p>{fmtDate(batch.createdAt)}</div>
          <div><p className="text-gray-500 text-xs">Completed</p>{fmtDate(batch.completedAt)}</div>
        </div>
        <BatchCounters batch={batch} />
        {batch.errorMessage && <p className="text-sm text-red-600 mt-3">{batch.errorMessage}</p>}
        <div className="flex gap-4 mt-4 text-sm">
          <Link className="text-navy-700 hover:underline" to={`/customers?importBatchId=${batch._id}`}>View customers from this batch</Link>
          <Link className="text-navy-700 hover:underline" to={`/duplicates?importBatchId=${batch._id}`}>View duplicate cases from this batch</Link>
        </div>
      </div>

      <div className="card">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold">Row errors ({batch.rowErrors?.length || 0})</div>
        {!batch.rowErrors?.length ? <Empty title="No row errors" /> : (
          <table className="w-full">
            <thead><tr><th className="table-th">Row</th><th className="table-th">Error</th><th className="table-th">Raw data</th></tr></thead>
            <tbody>
              {batch.rowErrors.map((r, i) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className="table-td">{r.rowNumber}</td>
                  <td className="table-td text-red-700">{r.error}</td>
                  <td className="table-td text-xs font-mono max-w-md truncate">{JSON.stringify(r.rawData)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
