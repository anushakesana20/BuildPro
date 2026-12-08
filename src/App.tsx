import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Suspense, lazy, useEffect } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ProjectProvider } from '@/context/ProjectContext';
import Layout from '@/components/Layout';
import Home from '@/pages/Home';
import Login from '@/pages/Login';
import Signup from '@/pages/Signup';
import About from '@/pages/About';
import PlanYourHouse from '@/pages/PlanYourHouse';
import PlotDetails from '@/pages/PlotDetails';
import HouseTypeSelection from '@/pages/HouseTypeSelection';
import HouseRequirements from '@/pages/HouseRequirements';
import ForgotPassword from '@/pages/ForgotPassword';
import ResetPassword from '@/pages/ResetPassword';
import Contact from '@/pages/Contact';

const loadFloorPlanView = () => import('@/pages/FloorPlanView');
const loadVisualization3D = () => import('@/pages/Visualization3D');
const loadCostEstimator = () => import('@/pages/CostEstimator');
const FloorPlanView = lazy(loadFloorPlanView);
const Visualization3D = lazy(loadVisualization3D);
const CostEstimator = lazy(loadCostEstimator);

/**
 * The wizard's later pages are separate chunks. Start loading them as soon as the user is anywhere in the wizard, so that moving between steps
 * (and the "Generate Floor Plan" button on a page that needs a plan) never waits on a cold download behind a "Loading..." screen.
 * Failures are ignored here: React.lazy retries the import when the page is actually opened.
 */
export function prefetchPlanPages(): void {
  for (const load of [loadFloorPlanView, loadVisualization3D, loadCostEstimator]) void load().catch(() => undefined);
}
const Materials = lazy(() => import('@/pages/Materials'));
const Labour = lazy(() => import('@/pages/Labour'));
const LabourProfile = lazy(() => import('@/pages/LabourProfile'));
const Messages = lazy(() => import('@/pages/Messages'));
const MyProjects = lazy(() => import('@/pages/MyProjects'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Profile = lazy(() => import('@/pages/Profile'));
const Admin = lazy(() => import('@/pages/Admin'));
const WorkerApplication = lazy(() => import('@/pages/WorkerApplication'));

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-stone-50"><div className="text-stone-500">Loading...</div></div>;
  // remember where the user was going so login can send them back (validated by safeRedirectPath in Login)
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/**
 * UI gate for the admin area. This is a convenience only: every admin read/write is enforced by Row Level Security and
 * admin-only database functions, so bypassing this component gives no access to data.
 */
function AdminRoute({ children }: { children: React.ReactNode }) {
  const { session, loading, profile, isAdmin } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen flex items-center justify-center bg-stone-50"><div className="text-stone-500">Loading...</div></div>;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!profile) return <div className="min-h-[50vh] flex items-center justify-center text-stone-500">Checking permissions...</div>;
  if (!isAdmin) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function LazyPage({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<div className="flex items-center justify-center min-h-[60vh] text-stone-500">Loading...</div>}>{children}</Suspense>;
}

export function AppRoutes() {
  const inWizard = useLocation().pathname.startsWith('/plan');
  useEffect(() => { if (inWizard) prefetchPlanPages(); }, [inWizard]);
  return (
    <Routes>
      <Route path="/" element={<Layout><Home /></Layout>} />
      <Route path="/login" element={<Layout><Login /></Layout>} />
      <Route path="/signup" element={<Layout><Signup /></Layout>} />
      <Route path="/forgot-password" element={<Layout><ForgotPassword /></Layout>} />
      <Route path="/reset-password" element={<Layout><ResetPassword /></Layout>} />
      <Route path="/about" element={<Layout><About /></Layout>} />
      <Route path="/contact" element={<Layout><Contact /></Layout>} />
      <Route path="/dashboard" element={<ProtectedRoute><Layout><LazyPage><Dashboard /></LazyPage></Layout></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><Layout><LazyPage><Profile /></LazyPage></Layout></ProtectedRoute>} />
      <Route path="/worker/application" element={<ProtectedRoute><Layout><LazyPage><WorkerApplication /></LazyPage></Layout></ProtectedRoute>} />
      <Route path="/admin" element={<AdminRoute><Layout><LazyPage><Admin /></LazyPage></Layout></AdminRoute>} />
      <Route path="/plan" element={<Layout><PlanYourHouse /></Layout>} />
      <Route path="/plan/plot" element={<Layout><PlotDetails /></Layout>} />
      <Route path="/plan/house-type" element={<Layout><HouseTypeSelection /></Layout>} />
      <Route path="/plan/requirements" element={<Layout><HouseRequirements /></Layout>} />
      <Route path="/plan/floor-plan" element={<Layout><LazyPage><FloorPlanView /></LazyPage></Layout>} />
      <Route path="/plan/3d" element={<Layout><LazyPage><Visualization3D /></LazyPage></Layout>} />
      <Route path="/plan/cost" element={<Layout><LazyPage><CostEstimator /></LazyPage></Layout>} />
      <Route path="/materials" element={<Layout><LazyPage><Materials /></LazyPage></Layout>} />
      <Route path="/labour" element={<Layout><LazyPage><Labour /></LazyPage></Layout>} />
      <Route path="/labour/:id" element={<Layout><LazyPage><LabourProfile /></LazyPage></Layout>} />
      <Route path="/messages" element={<ProtectedRoute><Layout><LazyPage><Messages /></LazyPage></Layout></ProtectedRoute>} />
      <Route path="/projects" element={<ProtectedRoute><Layout><LazyPage><MyProjects /></LazyPage></Layout></ProtectedRoute>} />
      <Route path="/floor-plan" element={<Layout><LazyPage><FloorPlanView /></LazyPage></Layout>} />
      <Route path="/3d" element={<Layout><LazyPage><Visualization3D /></LazyPage></Layout>} />
      <Route path="/cost" element={<Layout><LazyPage><CostEstimator /></LazyPage></Layout>} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ProjectProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ProjectProvider>
    </AuthProvider>
  );
}
