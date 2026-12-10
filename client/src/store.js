import { configureStore } from '@reduxjs/toolkit';
import authReducer from './features/auth/authSlice';
import customersReducer from './features/customers/customersSlice';
import duplicatesReducer from './features/duplicates/duplicatesSlice';
import reviewsReducer from './features/reviews/reviewsSlice';
import dashboardReducer from './features/dashboard/dashboardSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    customers: customersReducer,
    duplicates: duplicatesReducer,
    reviews: reviewsReducer,
    dashboard: dashboardReducer,
  },
});
