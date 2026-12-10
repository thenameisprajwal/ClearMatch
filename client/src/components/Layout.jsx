import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { LayoutDashboard, Upload, Users, ClipboardCheck, Copy, Network, ScrollText, LogOut, Shuffle } from 'lucide-react';
import { logout } from '../features/auth/authSlice';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ['Admin', 'Reviewer', 'Analyst'], end: true },
  { to: '/import', label: 'Import', icon: Upload, roles: ['Admin', 'Analyst'] },
  { to: '/customers', label: 'Customers', icon: Users, roles: ['Admin', 'Reviewer', 'Analyst'] },
  { to: '/reviews', label: 'Review Queue', icon: ClipboardCheck, roles: ['Admin', 'Reviewer'] },
  { to: '/assignments', label: 'Assignments', icon: Shuffle, roles: ['Admin', 'Analyst'] },
  { to: '/duplicates', label: 'Duplicate Cases', icon: Copy, roles: ['Admin', 'Reviewer', 'Analyst'] },
  { to: '/identities', label: 'Identity Groups', icon: Network, roles: ['Admin', 'Reviewer', 'Analyst'] },
  { to: '/audit', label: 'Audit Log', icon: ScrollText, roles: ['Admin', 'Analyst', 'Reviewer'] },
];

export default function Layout() {
  const { user } = useSelector((s) => s.auth);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleLogout = () => {
    dispatch(logout());
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex">
      <aside className="w-60 bg-navy-900 text-white flex flex-col shrink-0">
        <div className="px-5 py-5 border-b border-white/10">
          <p className="text-lg font-semibold">ClearMatch</p>
          <p className="text-xs text-navy-200">Identity Resolution</p>
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {NAV.filter((n) => n.roles.includes(user?.role)).map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2 rounded-lg text-sm ${
                  isActive ? 'bg-white/15 font-medium' : 'text-navy-100 hover:bg-white/10'
                }`
              }
            >
              <Icon size={16} /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="p-4 border-t border-white/10 text-sm">
          <p className="font-medium truncate">{user?.name}</p>
          <p className="text-xs text-navy-200 mb-3">{user?.role}</p>
          <button onClick={handleLogout} className="flex items-center gap-2 text-navy-100 hover:text-white">
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>
      <main className="flex-1 p-8 overflow-x-auto">
        <Outlet />
      </main>
    </div>
  );
}
