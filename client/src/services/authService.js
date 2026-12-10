import api from './api';
export const loginApi = async (credentials) => {
  const { data } = await api.post('/auth/login', credentials);
  return data;
};
export const getMeApi = async () => {
  const { data } = await api.get('/auth/me');
  return data;
};
