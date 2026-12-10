import api from './api';
export const getGoldenRecord = (id) => api.get(`/golden-records/${id}`);
