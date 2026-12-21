import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../context/AuthContext';
import NotFound from '../pages/NotFound';
import { Spinner } from './ui';

/** Sends guests to sign in (and back afterwards). With `role="admin"`, shoppers get a 404. */
export default function RequireAuth({ children, role }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  if (role && user.role !== role) return <NotFound />;
  return children;
}
