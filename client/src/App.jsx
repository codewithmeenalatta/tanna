import { lazy, Suspense } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { CrashScreen } from './components/ErrorBoundary';
import Layout from './components/Layout';
import RequireAuth from './components/RequireAuth';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { ToastProvider } from './context/ToastContext';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import { Spinner } from './components/ui';

const Shop = lazy(() => import('./pages/Shop'));
const Product = lazy(() => import('./pages/Product'));
const Wishlist = lazy(() => import('./pages/Wishlist'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const Pricing = lazy(() => import('./pages/Pricing'));
const Lookbook = lazy(() => import('./pages/Lookbook'));
const Studio = lazy(() => import('./pages/Studio'));
const AccountLayout = lazy(() => import('./pages/account/AccountLayout'));
const Overview = lazy(() => import('./pages/account/Overview'));
const Profile = lazy(() => import('./pages/account/Profile'));
const Addresses = lazy(() => import('./pages/account/Addresses'));
const Orders = lazy(() => import('./pages/account/Orders'));
const OrderDetail = lazy(() => import('./pages/account/OrderDetail'));
const Gallery = lazy(() => import('./pages/account/Gallery'));
const Plan = lazy(() => import('./pages/account/Plan'));
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const Dashboard = lazy(() => import('./pages/admin/Dashboard'));
const Products = lazy(() => import('./pages/admin/Products'));
const ProductEditor = lazy(() => import('./pages/admin/ProductEditor'));
const Sync = lazy(() => import('./pages/admin/Sync'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders'));
const Users = lazy(() => import('./pages/admin/Users'));
const Engine = lazy(() => import('./pages/admin/Engine'));

const router = createBrowserRouter([
  {
    element: <Layout />,
    errorElement: <CrashScreen />,
    children: [
      // A pathless route, so a crashed page keeps the header and footer.
      {
        errorElement: <CrashScreen />,
        children: [
          { index: true, element: <Home /> },
          { path: 'shop', element: <Shop /> },
          { path: 'product/:slug', element: <Product /> },
          { path: 'wishlist', element: <Wishlist /> },
          { path: 'bag', element: <Cart /> },
          {
            path: 'checkout',
            element: (
              <RequireAuth>
                <Checkout />
              </RequireAuth>
            ),
          },
          { path: 'login', element: <Login /> },
          { path: 'register', element: <Register /> },
          {
            path: 'verify-email',
            element: (
              <RequireAuth>
                <VerifyEmail />
              </RequireAuth>
            ),
          },
          { path: 'forgot-password', element: <ForgotPassword /> },
          { path: 'pricing', element: <Pricing /> },
          { path: 'lookbook', element: <Lookbook /> },
          { path: 'studio', element: <Studio /> },
          {
            path: 'account',
            element: (
              <RequireAuth>
                <AccountLayout />
              </RequireAuth>
            ),
            children: [
              { index: true, element: <Overview /> },
              { path: 'profile', element: <Profile /> },
              { path: 'addresses', element: <Addresses /> },
              { path: 'orders', element: <Orders /> },
              { path: 'orders/:number', element: <OrderDetail /> },
              { path: 'gallery', element: <Gallery /> },
              { path: 'plan', element: <Plan /> },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
  {
    // The admin panel has its own layout (sidebar, no shop header or footer).
    path: 'admin',
    errorElement: <CrashScreen />,
    element: (
      <Suspense fallback={<Spinner />}>
        <RequireAuth role="admin">
          <AdminLayout />
        </RequireAuth>
      </Suspense>
    ),
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'products', element: <Products /> },
      { path: 'products/new', element: <ProductEditor /> },
      { path: 'products/:id', element: <ProductEditor /> },
      { path: 'sync', element: <Sync /> },
      { path: 'orders', element: <AdminOrders /> },
      { path: 'users', element: <Users /> },
      { path: 'engine', element: <Engine /> },
    ],
  },
]);

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <CartProvider>
          <RouterProvider router={router} />
        </CartProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
