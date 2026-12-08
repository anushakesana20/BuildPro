import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { Building2, Menu, X, User, LogOut, Home, Ruler, LayoutGrid, Box, Calculator, Package, HardHat, FolderOpen, Info, LayoutDashboard, Mail, Shield, MessageSquare } from 'lucide-react';
import type { ReactNode } from 'react';
import { useUnreadMessages } from '@/hooks/useUnreadMessages';

const navItems = [
  { label: 'Home', path: '/', icon: Home },
  { label: 'Plan Your House', path: '/plan', icon: Ruler },
  { label: 'My Projects', path: '/projects', icon: FolderOpen },
  { label: '2D Floor Plan', path: '/plan/floor-plan', icon: LayoutGrid },
  { label: '3D Visualization', path: '/plan/3d', icon: Box },
  { label: 'Cost Estimator', path: '/plan/cost', icon: Calculator },
  { label: 'Materials', path: '/materials', icon: Package },
  { label: 'Labour', path: '/labour', icon: HardHat },
  { label: 'About', path: '/about', icon: Info },
  { label: 'Contact', path: '/contact', icon: Mail },
];

const PLAN_TOOL_PATHS = ['/plan/floor-plan', '/plan/3d', '/plan/cost'];
const dashboardItem = { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard };
const adminItem = { label: 'Admin', path: '/admin', icon: Shield };
const messagesItem = { label: 'Messages', path: '/messages', icon: MessageSquare };

export default function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { session, user, signOut, isAdmin, profile, workerApplication } = useAuth();
  const { count: unread } = useUnreadMessages(!!session);
  // people who applied as workers get a link to their application status (shown for every status; approved workers see "My Worker Profile")
  const workerItem = workerApplication && !isAdmin ? [{ label: workerApplication.status === 'approved' ? 'My Worker Profile' : 'Worker Application', path: '/worker/application', icon: HardHat }] : [];
  const items = [navItems[0], ...(session ? [dashboardItem] : []), ...navItems.slice(1, 8), ...(session ? [messagesItem] : []), ...(session ? workerItem : []), ...navItems.slice(8), ...(isAdmin ? [adminItem] : [])];
  const displayName = profile?.full_name || user?.user_metadata?.name || user?.email?.split('@')[0] || 'User';
  const location = useLocation();
  const inlineItems = items.filter(i => !PLAN_TOOL_PATHS.includes(i.path));
  const planTools = items.filter(i => PLAN_TOOL_PATHS.includes(i.path));
  const inPlanArea = location.pathname.startsWith('/plan') || ['/floor-plan', '/3d', '/cost'].includes(location.pathname);
  const navigate = useNavigate();

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    if (path === '/plan') {
      return location.pathname === '/plan' || (
        location.pathname.startsWith('/plan/') &&
        !['/plan/floor-plan', '/plan/3d', '/plan/cost'].includes(location.pathname)
      );
    }
    if (path === '/plan/floor-plan') return ['/plan/floor-plan', '/floor-plan'].includes(location.pathname);
    if (path === '/plan/3d') return ['/plan/3d', '/3d'].includes(location.pathname);
    if (path === '/plan/cost') return ['/plan/cost', '/cost'].includes(location.pathname);
    return location.pathname === path || location.pathname.startsWith(`${path}/`);
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col">
      <header className="bg-white border-b border-stone-200 sticky top-0 z-50 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <Link to="/" className="flex items-center gap-2 shrink-0">
              <div className="w-10 h-10 bg-amber-600 rounded-lg flex items-center justify-center">
                <Building2 className="w-6 h-6 text-white" />
              </div>
              <div>
                <span className="text-lg font-bold text-stone-900">BuildPro</span>
                <span className="text-xs text-stone-500 block leading-none -mt-0.5">Construction Management</span>
              </div>
            </Link>

            <nav className="hidden xl:flex items-center gap-1" aria-label="Main">
              {inlineItems.map(item => {
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`px-3 py-2 rounded-md text-sm font-medium flex items-center gap-1.5 transition-colors ${
                      isActive(item.path)
                        ? 'bg-amber-50 text-amber-700'
                        : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                    }`}
                  >
                    {item.label}
                    {item.path === '/messages' && unread > 0 && (
                      <span aria-label={`${unread} unread message${unread === 1 ? '' : 's'}`} className="min-w-5 h-5 px-1.5 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center">{unread}</span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="hidden xl:flex items-center gap-3">
              {session ? (
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-sm">
                    <div className="w-8 h-8 bg-amber-100 rounded-full flex items-center justify-center">
                      <User className="w-4 h-4 text-amber-700" />
                    </div>
                    <Link to="/profile" className="text-stone-700 font-medium hover:text-amber-700" title="Your profile">
                      {displayName}
                    </Link>
                  </div>
                  <button
                    onClick={handleSignOut}
                    className="p-2 text-stone-500 hover:text-stone-700 hover:bg-stone-100 rounded-md transition-colors"
                    title="Sign out"
                  >
                    <LogOut className="w-5 h-5" />
                  </button>
                </div>
              ) : (
                <>
                  <Link to="/login" className="text-sm font-medium text-stone-600 hover:text-stone-900 px-3 py-2">
                    Login
                  </Link>
                  <Link to="/signup" className="text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 px-4 py-2 rounded-md transition-colors">
                    Sign Up
                  </Link>
                </>
              )}
            </div>

            <button
              className="xl:hidden p-2 text-stone-600"
              onClick={() => setMobileOpen(!mobileOpen)}
            >
              {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="xl:hidden border-t border-stone-200 bg-white">
            <nav className="px-4 py-3 space-y-1 max-h-[calc(100vh-4rem)] overflow-y-auto">
              {items.map(item => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    onClick={() => setMobileOpen(false)}
                    className={`px-3 py-2 rounded-md text-sm font-medium flex items-center gap-2 ${
                      isActive(item.path)
                        ? 'bg-amber-50 text-amber-700'
                        : 'text-stone-600 hover:bg-stone-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                    {item.path === '/messages' && unread > 0 && (
                      <span aria-label={`${unread} unread message${unread === 1 ? '' : 's'}`} className="min-w-5 h-5 px-1.5 rounded-full bg-amber-600 text-white text-xs flex items-center justify-center">{unread}</span>
                    )}
                  </Link>
                );
              })}
              <div className="pt-3 border-t border-stone-200">
                {session ? (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 px-3 py-2 text-sm text-stone-700">
                      <User className="w-4 h-4" />
                      <Link to="/profile" onClick={() => setMobileOpen(false)}>{displayName}</Link>
                    </div>
                    <button
                      onClick={() => { handleSignOut(); setMobileOpen(false); }}
                      className="w-full text-left px-3 py-2 text-sm text-stone-600 hover:bg-stone-100 rounded-md flex items-center gap-2"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign out
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Link to="/login" onClick={() => setMobileOpen(false)} className="flex-1 text-center text-sm font-medium text-stone-600 border border-stone-300 px-4 py-2 rounded-md">
                      Login
                    </Link>
                    <Link to="/signup" onClick={() => setMobileOpen(false)} className="flex-1 text-center text-sm font-medium text-white bg-amber-600 px-4 py-2 rounded-md">
                      Sign Up
                    </Link>
                  </div>
                )}
              </div>
            </nav>
          </div>
        )}
        {inPlanArea && (
          <div className="border-t border-stone-100 bg-stone-50">
            <nav className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center gap-1 overflow-x-auto py-1.5" aria-label="Plan tools">
              <span className="text-xs text-stone-400 mr-1 shrink-0">Plan tools:</span>
              {planTools.map(item => {
                const Icon = item.icon;
                return (
                  <Link key={item.path} to={item.path}
                    className={`shrink-0 px-3 py-1.5 rounded-md text-sm font-medium flex items-center gap-1.5 transition-colors ${isActive(item.path) ? 'bg-amber-100 text-amber-800' : 'text-stone-600 hover:bg-stone-100'}`}>
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        {children}
      </main>

      <footer className="bg-stone-900 text-stone-300 py-8 mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-amber-600 rounded-lg flex items-center justify-center">
                  <Building2 className="w-5 h-5 text-white" />
                </div>
                <span className="text-lg font-bold text-white">BuildPro</span>
              </div>
              <p className="text-sm text-stone-400 max-w-md">
                Smart construction planning from plot measurements to floor plans, 3D visualization, and cost estimation.
              </p>
            </div>
            <div className="text-sm text-stone-400 max-w-lg">
              <p className="font-medium text-stone-300 mb-2">Disclaimer</p>
              <p>
                BuildPro provides preliminary planning and approximate estimates for educational and planning purposes.
                Final architectural, structural, electrical, plumbing, Vastu, legal, and construction decisions should be
                verified by qualified professionals and local authorities.
              </p>
            </div>
          </div>
          <div className="mt-6 pt-6 border-t border-stone-800 text-sm text-stone-500">
            © {new Date().getFullYear()} BuildPro. For educational demonstration purposes.
          </div>
        </div>
      </footer>
    </div>
  );
}
