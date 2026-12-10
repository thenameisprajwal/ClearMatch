import api from './api';
export const getDuplicates = (params) => api.get('/duplicates', { params });
export const getDuplicate = (id) => api.get(`/duplicates/${id}`);
