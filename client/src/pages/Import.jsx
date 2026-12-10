import { useEffect, useRef, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Upload, Download } from 'lucide-react';
import { uploadCSV, getImportStatus, getImportBatches, downloadSampleCSV } from '../services/importService';
import {
  PageHeader, Badge, Spinner, Empty, ErrorBox, Pagination, StageStepper, BatchCounters,
  isActiveBatch, errMsg, fmtDate,
} from '../components/ui';

const SOURCES = ['Branch', 'Website', 'Mobile', 'LoanOrigination', 'Legacy', 'Manual'];

export default function Import() {
  const [file, setFile] = useState(null);
  const [source, setSource] = useState('Branch');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null); // batch being tracked
  const [history, setHistory] = useState({ batches: [], pagination: null });
  const [page, setPage] = useState(1);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const inputRef = useRef(null);

  const loadHistory = useCallback(async () => {
    try {
      const r = await getImportBatches({ page, limit: 10 });
      setHistory({ batches: r.data.batches, pagination: r.data.pagination });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoadingHistory(false);
    }
  }, [page]);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  // Poll the tracked batch until the server says complete/failed.
  useEffect(() => {
    if (!active || !isActiveBatch(active)) return undefined;
    const t = setInterval(async () => {
      try {
        const r = await getImportStatus(active._id);
        setActive(r.data.batch);
        if (!isActiveBatch(r.data.batch)) {
          clearInterval(t);
          loadHistory();
          if (r.data.batch.status === 'complete') toast.success('Import complete');
          else toast.error('Import failed');
        }
      } catch (e) {
        clearInterval(t);
        setError(errMsg(e));
      }
    }, 1500);
    return () => clearInterval(t);
  }, [active, loadHistory]);

  const pick = (f) => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith('.csv')) { toast.error('Only .csv files are accepted'); return; }
    setFile(f);
  };

  const submit = async () => {
    if (!file) return;
    setError('');
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('sourceSystem', source);
      const r = await uploadCSV(fd);
      toast.success('Upload accepted, processing started');
      const s = await getImportStatus(r.data.batchId);
      setActive(s.data.batch);
      setFile(null);
      loadHistory();
    } catch (e) {
      setError(errMsg(e, 'Upload failed'));
    } finally {
      setUploading(false);
    }
  };

  const sample = async () => {
    try { await downloadSampleCSV(); } catch (e) { toast.error(errMsg(e, 'Could not download sample')); }
  };

  return (
    <div>
      <PageHeader title="Import customers" subtitle="Upload a CSV from one source system. Nothing is imported until you upload.">
        <button className="btn-secondary flex items-center gap-2" onClick={sample}><Download size={14} /> Sample CSV</button>
      </PageHeader>
      <ErrorBox message={error} />

      <div className="card p-6 mb-6">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files[0]); }}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer ${dragging ? 'border-navy-600 bg-navy-50' : 'border-gray-300'}`}
        >
          <Upload className="mx-auto mb-2 text-gray-400" />
          <p className="text-sm font-medium">{file ? file.name : 'Drag a CSV here or click to choose'}</p>
          <p className="text-xs text-gray-500 mt-1">
            Columns: customerId (required), sourceSystem, name, dob, phone, email, address, ucic, ucicVerified, ucicVerificationSource. Max 10 MB.
          </p>
          <input ref={inputRef} type="file" accept=".csv" className="hidden" onChange={(e) => pick(e.target.files[0])} />
        </div>
        <div className="flex items-end gap-4 mt-4">
          <div>
            <label className="form-label">Source system</label>
            <select className="form-input" value={source} onChange={(e) => setSource(e.target.value)}>
              {SOURCES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <button className="btn-primary" disabled={!file || uploading} onClick={submit}>
            {uploading ? 'Uploading…' : 'Upload and process'}
          </button>
        </div>
      </div>

      {active && (
        <div className="card p-6 mb-6">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="font-semibold">{active.filename}</p>
              <p className="text-xs text-gray-500">Batch {active._id}</p>
            </div>
            <Badge status={active.status} />
          </div>
          <StageStepper status={active.status} />
          <div className="mt-4"><BatchCounters batch={active} /></div>
          {active.errorMessage && <p className="text-sm text-red-600 mt-3">{active.errorMessage}</p>}
          <Link to={`/import/${active._id}`} className="text-sm text-navy-700 hover:underline mt-3 inline-block">Open batch details</Link>
        </div>
      )}

      <div className="card">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold">Import history</div>
        {loadingHistory ? <Spinner /> : history.batches.length === 0 ? (
          <Empty title="No imports yet" hint="Upload your first CSV above." />
        ) : (
          <table className="w-full">
            <thead>
              <tr>
                {['File', 'Source', 'Uploaded by', 'Uploaded', 'Rows', 'Pairs', 'Auto', 'Review', 'Rejected', 'Status'].map((h) => <th key={h} className="table-th">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {history.batches.map((b) => (
                <tr key={b._id} className="border-t border-gray-100">
                  <td className="table-td"><Link className="text-navy-700 hover:underline" to={`/import/${b._id}`}>{b.filename}</Link></td>
                  <td className="table-td">{b.sourceSystem}</td>
                  <td className="table-td">{b.uploadedBy?.name || '—'}</td>
                  <td className="table-td">{fmtDate(b.createdAt)}</td>
                  <td className="table-td">{b.successRows}/{b.totalRows}</td>
                  <td className="table-td">{b.candidatePairs}</td>
                  <td className="table-td">{b.autoLinked}</td>
                  <td className="table-td">{b.casesForReview}</td>
                  <td className="table-td">{b.rejectedPairs}</td>
                  <td className="table-td"><Badge status={b.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Pagination pagination={history.pagination} onPage={setPage} />
      </div>
    </div>
  );
}
