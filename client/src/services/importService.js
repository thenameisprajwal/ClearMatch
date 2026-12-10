import api from './api';

export const uploadCSV = (formData, onProgress) =>
  api.post('/import', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: onProgress,
  });
export const getImportStatus = (id) => api.get(`/import/${id}/status`);
export const getImportBatches = (params) => api.get('/import', { params });

// Sample CSV needs the auth header, so fetch as a blob and save it.
export const downloadSampleCSV = async () => {
  const res = await api.get('/import/sample', { responseType: 'blob' });
  const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sample_customers.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
};
