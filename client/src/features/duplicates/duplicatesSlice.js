import { createSlice } from '@reduxjs/toolkit';

const duplicatesSlice = createSlice({
  name: 'duplicates',
  initialState: { items: [], total: 0, page: 1, loading: false, error: null },
  reducers: {
    setDuplicates: (state, action) => {
      state.items = action.payload.cases;
      state.total = action.payload.total;
    },
    setPage: (state, action) => { state.page = action.payload; },
    setLoading: (state, action) => { state.loading = action.payload; },
    setError: (state, action) => { state.error = action.payload; },
    updateCase: (state, action) => {
      const idx = state.items.findIndex(c => c._id === action.payload._id);
      if (idx !== -1) state.items[idx] = action.payload;
    },
  },
});

export const { setDuplicates, setPage, setLoading, setError, updateCase } = duplicatesSlice.actions;
export default duplicatesSlice.reducer;
