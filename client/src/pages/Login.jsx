import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import { loginUser, clearError } from '../features/auth/authSlice';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error } = useSelector((s) => s.auth);

  const submit = async (e) => {
    e.preventDefault();
    const result = await dispatch(loginUser({ email, password }));
    if (loginUser.fulfilled.match(result)) navigate(location.state?.from?.pathname || '/', { replace: true });
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-navy-950 px-4">
      <form onSubmit={submit} className="card w-full max-w-sm p-8">
        <h1 className="text-2xl font-semibold text-navy-900">ClearMatch</h1>
        <p className="text-sm text-gray-500 mb-6">Sign in to resolve duplicate customer identities</p>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2 mb-4">{error}</div>}
        <label className="form-label">Email</label>
        <input className="form-input mb-4" type="email" value={email} required
          onChange={(e) => { setEmail(e.target.value); dispatch(clearError()); }} />
        <label className="form-label">Password</label>
        <input className="form-input mb-6" type="password" value={password} required
          onChange={(e) => { setPassword(e.target.value); dispatch(clearError()); }} />
        <button className="btn-primary w-full" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
