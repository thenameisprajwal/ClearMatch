import api from './api';
export const getWorkload = () => api.get('/assignments/workload');
export const getAssignable = (params) => api.get('/assignments/cases', { params });
export const runAutoAssign = () => api.post('/assignments/run');
export const runRebalance = () => api.post('/assignments/rebalance');
export const reassignCases = (caseIds, toUserId) => api.post('/assignments/reassign', { caseIds, toUserId });
export const assignCount = (toUserId, count) => api.post('/assignments/assign-count', { toUserId, count });
