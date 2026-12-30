import { lazy, Suspense } from 'react';
import { APP_ROUTES, RouterProvider, useRouter } from '@/app/router/RouterProvider';
import { LoadingState } from '@/components/feedback';
import { ProtectedRoute } from '@/features/auth/ProtectedRoute';
import { LandingPage } from '@/features/landing';
import type { UserRole } from '@/types/domain';

const LoginPage = lazy(() =>
  import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const StudentRegisterPage = lazy(() =>
  import('@/features/auth/StudentRegisterPage').then((m) => ({ default: m.StudentRegisterPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('@/features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const AcceptInvitationPage = lazy(() =>
  import('@/features/auth/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage })),
);
const ChangePasswordPage = lazy(() =>
  import('@/features/auth/ChangePasswordPage').then((m) => ({ default: m.ChangePasswordPage })),
);
const MfaPage = lazy(() =>
  import('@/features/auth/MfaPage').then((m) => ({ default: m.MfaPage })),
);
const DesignSystemPage = lazy(() =>
  import('@/features/design-system/DesignSystemPage').then((m) => ({
    default: m.DesignSystemPage,
  })),
);
const StudentDashboardPage = lazy(() =>
  import('@/features/portal-student/StudentDashboardPage').then((m) => ({
    default: m.StudentDashboardPage,
  })),
);
const CreateComplaintPage = lazy(() =>
  import('@/features/portal-student/CreateComplaintPage').then((m) => ({
    default: m.CreateComplaintPage,
  })),
);
const UniversalReportIssuePage = lazy(() =>
  import('@/features/portal-student/UniversalReportIssuePage').then((m) => ({
    default: m.UniversalReportIssuePage,
  })),
);
const MyComplaintsPage = lazy(() =>
  import('@/features/portal-student/MyComplaintsPage').then((m) => ({
    default: m.MyComplaintsPage,
  })),
);
const ComplaintDetailPage = lazy(() =>
  import('@/features/portal-student/ComplaintDetailPage').then((m) => ({
    default: m.ComplaintDetailPage,
  })),
);
const StudentNotificationsPage = lazy(() =>
  import('@/features/portal-student/StudentNotificationsPage').then((m) => ({
    default: m.StudentNotificationsPage,
  })),
);
const StudentProfilePage = lazy(() =>
  import('@/features/portal-student/StudentProfilePage').then((m) => ({
    default: m.StudentProfilePage,
  })),
);
const FacultyDashboardPage = lazy(() =>
  import('@/features/portal-faculty/FacultyDashboardPage').then((m) => ({
    default: m.FacultyDashboardPage,
  })),
);
const FacultyCreateRequestPage = lazy(() =>
  import('@/features/portal-faculty/FacultyPages').then((m) => ({
    default: m.FacultyCreateRequestPage,
  })),
);
const FacultyMyRequestsPage = lazy(() =>
  import('@/features/portal-faculty/FacultyPages').then((m) => ({
    default: m.FacultyMyRequestsPage,
  })),
);
const FacultyRequestDetailPage = lazy(() =>
  import('@/features/portal-faculty/FacultyPages').then((m) => ({
    default: m.FacultyRequestDetailPage,
  })),
);
const FacultyDepartmentRequestsPage = lazy(() =>
  import('@/features/portal-faculty/FacultyDepartmentRequestsPage').then((m) => ({
    default: m.FacultyDepartmentRequestsPage,
  })),
);
const FacultyNotificationsPage = lazy(() =>
  import('@/features/portal-faculty/FacultyPages').then((m) => ({
    default: m.FacultyNotificationsPage,
  })),
);
const FacultyProfilePage = lazy(() =>
  import('@/features/portal-faculty/FacultyProfilePage').then((m) => ({
    default: m.FacultyProfilePage,
  })),
);
const TechnicianDashboardPage = lazy(() =>
  import('@/features/portal-technician/TechnicianDashboardPage').then((m) => ({
    default: m.TechnicianDashboardPage,
  })),
);
const TechnicianWorkQueuePage = lazy(() =>
  import('@/features/portal-technician/TechnicianWorkQueuePage').then((m) => ({
    default: m.TechnicianWorkQueuePage,
  })),
);
const TechnicianTicketDetailPage = lazy(() =>
  import('@/features/portal-technician/TechnicianTicketDetailPage').then((m) => ({
    default: m.TechnicianTicketDetailPage,
  })),
);
const TechnicianNotificationsPage = lazy(() =>
  import('@/features/portal-technician/TechnicianNotificationsPage').then((m) => ({
    default: m.TechnicianNotificationsPage,
  })),
);
const TechnicianProfilePage = lazy(() =>
  import('@/features/portal-technician/TechnicianProfilePage').then((m) => ({
    default: m.TechnicianProfilePage,
  })),
);
const AdminDashboardPage = lazy(() =>
  import('@/features/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const AdminTicketsPage = lazy(() =>
  import('@/features/admin/AdminTicketsPage').then((m) => ({ default: m.AdminTicketsPage })),
);
const AdminDepartmentsPage = lazy(() =>
  import('@/features/admin/AdminDepartmentsPage').then((m) => ({ default: m.AdminDepartmentsPage })),
);
const AdminCategoriesPage = lazy(() =>
  import('@/features/admin/AdminCategoriesPage').then((m) => ({ default: m.AdminCategoriesPage })),
);
const AdminLocationsPage = lazy(() =>
  import('@/features/admin/AdminLocationsPage').then((m) => ({ default: m.AdminLocationsPage })),
);
const AdminUsersPage = lazy(() =>
  import('@/features/admin/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);
const AdminRolesPage = lazy(() =>
  import('@/features/admin/AdminRolesPage').then((m) => ({ default: m.AdminRolesPage })),
);
const AdminAssignmentsPage = lazy(() =>
  import('@/features/admin/AdminAssignmentsPage').then((m) => ({ default: m.AdminAssignmentsPage })),
);
const AdminSlaPage = lazy(() =>
  import('@/features/admin/AdminSlaPage').then((m) => ({ default: m.AdminSlaPage })),
);
const AdminEscalationsPage = lazy(() =>
  import('@/features/admin/AdminEscalationsPage').then((m) => ({ default: m.AdminEscalationsPage })),
);
const AdminAnnouncementsPage = lazy(() =>
  import('@/features/admin/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage })),
);
const AdminAnalyticsPage = lazy(() =>
  import('@/features/admin/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage })),
);
const AdminIntelligencePage = lazy(() =>
  import('@/features/admin/AdminIntelligencePage').then((m) => ({ default: m.AdminIntelligencePage })),
);
const AdminAuditLogsPage = lazy(() =>
  import('@/features/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage })),
);
const AdminSettingsPage = lazy(() =>
  import('@/features/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage })),
);
const AdminProfilePage = lazy(() =>
  import('@/features/admin/AdminProfilePage').then((m) => ({ default: m.AdminProfilePage })),
);

const ALL_ADMIN_ROLES: readonly UserRole[] = [
  'principal',
  'system_admin',
  'hod',
  'facility_manager',
];
const CAMPUS_ADMIN_ROLES: readonly UserRole[] = ['principal', 'system_admin'];

function AppRoutes() {
  const { pathname } = useRouter();

  const renderLazy = (node: React.ReactNode) => (
    <Suspense fallback={<RouteFallback />}>{node}</Suspense>
  );

  if (pathname === APP_ROUTES.login) {
    return renderLazy(<LoginPage />);
  }
  if (pathname === APP_ROUTES.registerStudent) {
    return renderLazy(<StudentRegisterPage />);
  }
  if (pathname === APP_ROUTES.forgotPassword) {
    return renderLazy(<ForgotPasswordPage />);
  }
  if (pathname === APP_ROUTES.resetPassword) {
    return renderLazy(<ResetPasswordPage />);
  }
  if (pathname === APP_ROUTES.acceptInvitation) {
    return renderLazy(<AcceptInvitationPage />);
  }
  if (pathname === APP_ROUTES.changePassword) {
    return renderLazy(<ChangePasswordPage />);
  }
  if (pathname === APP_ROUTES.mfa) {
    return renderLazy(<MfaPage />);
  }
  if (pathname === APP_ROUTES.designSystem) {
    return renderLazy(<DesignSystemPage />);
  }
  if (pathname === APP_ROUTES.reportIssue) {
    return (
      <ProtectedRoute
        allowedRoles={[
          'student',
          'faculty_staff',
          'technician',
          'hod',
          'facility_manager',
          'system_admin',
          'principal',
        ]}
      >
        {renderLazy(<UniversalReportIssuePage />)}
      </ProtectedRoute>
    );
  }

  // Student Portal Routes (Strictly guarded by verified backend role: 'student')
  if (pathname === APP_ROUTES.studentDashboard) {
    return (
      <ProtectedRoute allowedRoles={['student']}>
        {renderLazy(<StudentDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.studentCreateComplaint) {
    return (
      <ProtectedRoute allowedRoles={['student']}>
        {renderLazy(<CreateComplaintPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.studentComplaints) {
    return (
      <ProtectedRoute allowedRoles={['student']}>
        {renderLazy(<MyComplaintsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname.startsWith(`${APP_ROUTES.studentComplaints}/`)) {
    const rawId = pathname.slice(`${APP_ROUTES.studentComplaints}/`.length);
    const ticketId = decodeURIComponent(rawId);
    if (ticketId && ticketId !== 'new') {
      return (
        <ProtectedRoute allowedRoles={['student']}>
          {renderLazy(<ComplaintDetailPage ticketId={ticketId} />)}
        </ProtectedRoute>
      );
    }
  }
  if (pathname === APP_ROUTES.studentNotifications) {
    return (
      <ProtectedRoute allowedRoles={['student']}>
        {renderLazy(<StudentNotificationsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.studentProfile) {
    return (
      <ProtectedRoute allowedRoles={['student']}>
        {renderLazy(<StudentProfilePage />)}
      </ProtectedRoute>
    );
  }

  // Faculty & Staff Portal Routes (Strictly guarded by verified backend role: 'faculty_staff')
  if (pathname === APP_ROUTES.facultyDashboard) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.facultyCreateRequest) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyCreateRequestPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.facultyRequests) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyMyRequestsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname.startsWith(`${APP_ROUTES.facultyRequests}/`)) {
    const rawId = pathname.slice(`${APP_ROUTES.facultyRequests}/`.length);
    const ticketId = decodeURIComponent(rawId);
    if (ticketId && ticketId !== 'new') {
      return (
        <ProtectedRoute allowedRoles={['faculty_staff']}>
          {renderLazy(<FacultyRequestDetailPage ticketId={ticketId} />)}
        </ProtectedRoute>
      );
    }
  }
  if (pathname === APP_ROUTES.facultyDepartmentRequests) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyDepartmentRequestsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.facultyNotifications) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyNotificationsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.facultyProfile) {
    return (
      <ProtectedRoute allowedRoles={['faculty_staff']}>
        {renderLazy(<FacultyProfilePage />)}
      </ProtectedRoute>
    );
  }

  // Technician Portal Routes (Strictly guarded by verified backend role: 'technician')
  if (pathname === APP_ROUTES.technicianDashboard) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.technicianTickets) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianWorkQueuePage preset="all" />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.technicianInProgress) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianWorkQueuePage preset="in_progress" />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.technicianCompleted) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianWorkQueuePage preset="completed" />)}
      </ProtectedRoute>
    );
  }
  if (pathname.startsWith(`${APP_ROUTES.technicianTickets}/`)) {
    const rawId = pathname.slice(`${APP_ROUTES.technicianTickets}/`.length);
    const ticketId = decodeURIComponent(rawId);
    if (ticketId && ticketId !== 'in-progress' && ticketId !== 'completed') {
      return (
        <ProtectedRoute allowedRoles={['technician']}>
          {renderLazy(<TechnicianTicketDetailPage ticketId={ticketId} />)}
        </ProtectedRoute>
      );
    }
  }
  if (pathname === APP_ROUTES.technicianNotifications) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianNotificationsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.technicianProfile) {
    return (
      <ProtectedRoute allowedRoles={['technician']}>
        {renderLazy(<TechnicianProfilePage />)}
      </ProtectedRoute>
    );
  }

  // Administrative & Principal Super Admin Routes
  if (pathname === APP_ROUTES.principalDashboard) {
    return (
      <ProtectedRoute allowedRoles={['principal']}>
        {renderLazy(<AdminDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminDashboard) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.departmentDashboard) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminDashboardPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminTickets) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminTicketsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminAssignments) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminAssignmentsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminEscalations) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminEscalationsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminSla) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminSlaPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminAnalytics) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminAnalyticsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminIntelligence) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminIntelligencePage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminProfile) {
    return (
      <ProtectedRoute allowedRoles={ALL_ADMIN_ROLES}>
        {renderLazy(<AdminProfilePage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminDepartments) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminDepartmentsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminCategories) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminCategoriesPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminLocations) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminLocationsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminUsers) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminUsersPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminRoles) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminRolesPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminNotifications) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminAnnouncementsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminAuditLogs) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminAuditLogsPage />)}
      </ProtectedRoute>
    );
  }
  if (pathname === APP_ROUTES.adminSettings) {
    return (
      <ProtectedRoute allowedRoles={CAMPUS_ADMIN_ROLES}>
        {renderLazy(<AdminSettingsPage />)}
      </ProtectedRoute>
    );
  }

  return <LandingPage />;
}

function RouteFallback() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
      <LoadingState title="Loading page..." className="w-full max-w-sm" />
    </div>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <AppRoutes />
    </RouterProvider>
  );
}
