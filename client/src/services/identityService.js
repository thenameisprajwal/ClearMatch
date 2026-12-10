import api from './api';
export const getIdentities = (params) => api.get('/identities', { params });
export const getIdentity = (id) => api.get(`/identities/${id}`);
export const unlinkCustomer = (groupId, customerId, reason) =>
  api.post(`/identities/${groupId}/unlink`, { customerId, reason: reason || undefined });
