import { createSlice } from '@reduxjs/toolkit';

const reviewsSlice = createSlice({
  name: 'reviews',
  initialState: { items: [], total: 0, loading: false, error: null },
  reducers: {
    setReviews: (state, action) => {
      state.items = action.payload.cases;
      state.total = action.payload.total;
    },
    setLoading: (state, action) => { state.loading = action.payload; },
    setError: (state, action) => { state.error = action.payload; },
    removeReview: (state, action) => {
      state.items = state.items.filter(r => r._id !== action.payload);
    },
  },
});

export const { setReviews, setLoading, setError, removeReview } = reviewsSlice.actions;
export default reviewsSlice.reducer;
