import { createSlice } from '@reduxjs/toolkit';

const customersSlice = createSlice({
  name: 'customers',
  initialState: { items: [], total: 0, page: 1, loading: false, error: null },
  reducers: {
    setCustomers: (state, action) => {
      state.items = action.payload.customers;
      state.total = action.payload.total;
    },
    setPage: (state, action) => { state.page = action.payload; },
    setLoading: (state, action) => { state.loading = action.payload; },
    setError: (state, action) => { state.error = action.payload; },
  },
});

export const { setCustomers, setPage, setLoading, setError } = customersSlice.actions;
export default customersSlice.reducer;
