import api from './api';
export const getReviews = (params) => api.get('/reviews', { params });
export const submitDecision = (id, payload) => api.post(`/reviews/${id}/decision`, payload);
