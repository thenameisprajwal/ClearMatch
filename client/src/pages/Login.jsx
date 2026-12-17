
import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import { loginUser, clearError } from '../features/auth/authSlice';

const demoAccounts = [
  { role: 'Admin', email: 'admin@clearmatch.in' },
  { role: 'Analyst', email: 'analyst@clearmatch.in' },
  { role: 'Reviewer', email: 'reviewer@clearmatch.in' },
  { role: 'Reviewer', email: 'reviewer2@clearmatch.in' },
  { role: 'Reviewer', email: 'reviewer3@clearmatch.in' },
  { role: 'Senior Reviewer', email: 'senior@clearmatch.in' },
];

const demoPassword = 'ClearMatch@2024';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { loading, error } = useSelector((s) => s.auth);

  const selectAccount = (accountEmail) => {
    setEmail(accountEmail);
    setPassword(demoPassword);
    dispatch(clearError());
  };

  const submit = async (e) => {
    e.preventDefault();
    const result = await dispatch(loginUser({ email, password }));

    if (loginUser.fulfilled.match(result)) {
      navigate(
        location.state?.from?.pathname || '/',
        { replace: true }
      );
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 px-4 py-10 relative">

      {/* Demo Credentials - Top Right */}
      <div className="absolute top-5 right-5 w-72
        bg-white rounded-xl shadow-xl p-5 hidden md:block">

        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold text-navy-900">
            Demo Access
          </h2>
          <span className="text-xs font-semibold bg-green-100
            text-green-700 px-2 py-1 rounded-full">
            PUBLIC DEMO
          </span>
        </div>

        <p className="text-xs text-gray-500 mb-4">
          Select an account to autofill login credentials.
        </p>

        <div className="space-y-3">
          {demoAccounts.map((account) => (
            <button
              key={account.email}
              type="button"
              onClick={() => selectAccount(account.email)}
              className="w-full text-left p-2 rounded-lg
                border border-gray-100 hover:bg-blue-50
                hover:border-blue-200 transition"
            >
              <span className="block text-xs font-semibold
                text-navy-900">
                {account.role}
              </span>
              <span className="block text-xs text-gray-500">
                {account.email}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4 pt-3 border-t border-gray-200">
          <p className="text-xs font-semibold text-gray-600">
            Common Password
          </p>
          <p className="text-sm font-mono text-navy-900 mt-1">
            {demoPassword}
          </p>
        </div>
      </div>

      {/* Login Form */}
      <div className="min-h-[calc(100vh-5rem)]
        flex items-center justify-center">

        <form onSubmit={submit}
          className="card w-full max-w-sm p-8">

          <h1 className="text-2xl font-semibold text-navy-900">
            ClearMatch
          </h1>

          <p className="text-sm text-gray-500 mb-6">
            Sign in to resolve duplicate customer identities
          </p>

          {error && (
            <div className="bg-red-50 border border-red-200
              text-red-700 text-sm rounded-lg px-3 py-2 mb-4">
              {error}
            </div>
          )}

          <label className="form-label">Email</label>
          <input
            className="form-input mb-4"
            type="email"
            value={email}
            required
            onChange={(e) => {
              setEmail(e.target.value);
              dispatch(clearError());
            }}
          />

          <label className="form-label">Password</label>
          <input
            className="form-input mb-6"
            type="password"
            value={password}
            required
            onChange={(e) => {
              setPassword(e.target.value);
              dispatch(clearError());
            }}
          />

          <button
            className="btn-primary w-full"
            disabled={loading}
          >
            {loading ? 'Signing in…' : 'Sign in'}
          </button>

          {/* Mobile Demo Credentials */}
          <div className="md:hidden mt-6 pt-5 border-t
            border-gray-200">

            <h2 className="font-semibold text-navy-900 mb-2">
              Demo Credentials
            </h2>

            <p className="text-xs text-gray-500 mb-3">
              Tap an account to autofill the login form.
            </p>

            <div className="space-y-2">
              {demoAccounts.map((account) => (
                <button
                  key={account.email}
                  type="button"
                  onClick={() => selectAccount(account.email)}
                  className="block w-full text-left text-xs
                    text-blue-700 hover:underline"
                >
                  {account.role} — {account.email}
                </button>
              ))}
            </div>

            <p className="text-xs text-gray-600 mt-3">
              Password: <span className="font-mono font-semibold">
                {demoPassword}
              </span>
            </p>
          </div>

        </form>
      </div>
    </div>
  );
}
