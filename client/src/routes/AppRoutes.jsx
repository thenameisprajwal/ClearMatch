import { Routes, Route, Navigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import ProtectedRoute from './ProtectedRoute';
import Layout from '../components/Layout';
import Login from '../pages/Login';
import Dashboard from '../pages/Dashboard';
import Import from '../pages/Import';
import ImportDetail from '../pages/ImportDetail';
import Customers from '../pages/Customers';
import CustomerDetail from '../pages/CustomerDetail';
import ReviewQueue from '../pages/ReviewQueue';
import Duplicates from '../pages/Duplicates';
import CaseDetail from '../pages/CaseDetail';
import Identities from '../pages/Identities';
import IdentityDetail from '../pages/IdentityDetail';
import Audit from '../pages/Audit';
import Assignments from '../pages/Assignments';

export default function AppRoutes() {
  const { isAuthenticated } = useSelector((s) => s.auth);
  return (
    <Routes>
      <Route path="/login" element={isAuthenticated ? <Navigate to="/" replace /> : <Login />} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route index element={<Dashboard />} />
        <Route path="import" element={<ProtectedRoute allowedRoles={['Admin', 'Analyst']}><Import /></ProtectedRoute>} />
        <Route path="import/:id" element={<ImportDetail />} />
        <Route path="customers" element={<Customers />} />
        <Route path="customers/:id" element={<CustomerDetail />} />
        <Route path="reviews" element={<ProtectedRoute allowedRoles={['Admin', 'Reviewer']}><ReviewQueue /></ProtectedRoute>} />
        <Route path="reviews/:id" element={<ProtectedRoute allowedRoles={['Admin', 'Reviewer']}><CaseDetail /></ProtectedRoute>} />
        <Route path="assignments" element={<ProtectedRoute allowedRoles={['Admin', 'Analyst']}><Assignments /></ProtectedRoute>} />
        <Route path="duplicates" element={<Duplicates />} />
        <Route path="duplicates/:id" element={<CaseDetail />} />
        <Route path="identities" element={<Identities />} />
        <Route path="identities/:id" element={<IdentityDetail />} />
        <Route path="audit" element={<ProtectedRoute allowedRoles={['Admin', 'Analyst', 'Reviewer']}><Audit /></ProtectedRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
