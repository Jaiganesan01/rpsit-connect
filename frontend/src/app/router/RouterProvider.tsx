import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export const APP_ROUTES = {
  home: '/',
  login: '/login',
  registerStudent: '/register/student',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  acceptInvitation: '/invite/accept',
  changePassword: '/auth/change-password',
  mfa: '/auth/mfa',
  reportIssue: '/report-issue',
  studentDashboard: '/student/dashboard',
  studentCreateComplaint: '/student/complaints/new',
  studentComplaints: '/student/complaints',
  studentNotifications: '/student/notifications',
  studentProfile: '/student/profile',
  facultyDashboard: '/faculty/dashboard',
  facultyCreateRequest: '/faculty/requests/new',
  facultyRequests: '/faculty/requests',
  facultyDepartmentRequests: '/faculty/department-requests',
  facultyNotifications: '/faculty/notifications',
  facultyProfile: '/faculty/profile',
  technicianDashboard: '/technician/dashboard',
  technicianTickets: '/technician/tickets',
  technicianInProgress: '/technician/tickets/in-progress',
  technicianCompleted: '/technician/tickets/completed',
  technicianNotifications: '/technician/notifications',
  technicianProfile: '/technician/profile',
  departmentDashboard: '/department/dashboard',
  adminDashboard: '/admin/dashboard',
  principalDashboard: '/principal/dashboard',
  adminTickets: '/admin/tickets',
  adminDepartments: '/admin/departments',
  adminCategories: '/admin/categories',
  adminLocations: '/admin/locations',
  adminUsers: '/admin/users',
  adminRoles: '/admin/roles',
  adminAssignments: '/admin/assignments',
  adminSla: '/admin/sla',
  adminEscalations: '/admin/escalations',
  adminNotifications: '/admin/notifications',
  adminAnalytics: '/admin/analytics',
  adminIntelligence: '/admin/intelligence',
  adminAuditLogs: '/admin/audit-logs',
  adminSettings: '/admin/settings',
  adminProfile: '/admin/profile',
  designSystem: '/design-system',
} as const;

export type AppRoutePath = (typeof APP_ROUTES)[keyof typeof APP_ROUTES];

interface RouterContextValue {
  pathname: string;
  search: string;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextValue | null>(null);

function readLocation() {
  if (typeof window === 'undefined') {
    return { pathname: APP_ROUTES.home, search: '' };
  }
  return {
    pathname: window.location.pathname || APP_ROUTES.home,
    search: window.location.search || '',
  };
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [location, setLocation] = useState(readLocation);

  useEffect(() => {
    const handlePopState = () => {
      setLocation(readLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    if (typeof window === 'undefined') return;

    const url = new URL(to, window.location.origin);
    const nextPath = url.pathname;
    const nextSearch = url.search;
    const nextHash = url.hash;
    const fullTarget = `${nextPath}${nextSearch}${nextHash}`;

    if (options?.replace) {
      window.history.replaceState({}, '', fullTarget);
    } else {
      window.history.pushState({}, '', fullTarget);
    }

    setLocation({ pathname: nextPath, search: nextSearch });

    if (nextHash) {
      const id = nextHash.slice(1);
      window.requestAnimationFrame(() => {
        const target = document.getElementById(id);
        target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const value = useMemo<RouterContextValue>(
    () => ({
      pathname: location.pathname,
      search: location.search,
      navigate,
    }),
    [location.pathname, location.search, navigate],
  );

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterContextValue {
  const ctx = useContext(RouterContext);
  if (!ctx) throw new Error('useRouter must be used within RouterProvider');
  return ctx;
}
