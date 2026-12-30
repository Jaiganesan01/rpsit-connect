import { useAuth } from '@/app/providers';
import { AdminPortalShell } from '@/features/admin/AdminPortalShell';
import { FacultyPortalShell } from '@/features/portal-faculty/FacultyPortalShell';
import { CreateComplaintPage } from '@/features/portal-student/CreateComplaintPage';
import { TechnicianPortalShell } from '@/features/portal-technician/TechnicianPortalShell';

export function UniversalReportIssuePage() {
  const { user } = useAuth();
  const role = user?.role ?? 'student';

  if (role === 'student') {
    return <CreateComplaintPage />;
  }

  if (role === 'faculty_staff') {
    return (
      <CreateComplaintPage
        portalLabel="Faculty & Staff Portal"
        pageTitle="Report a Campus Issue"
        pageDescription="Describe the problem using text, voice, or photo. We will auto-fill the details and route it to the right department."
        dashboardPath="/faculty/dashboard"
        getDetailPath={(id) => `/faculty/requests/${encodeURIComponent(id)}`}
        renderShell={(children) => (
          <FacultyPortalShell activeNavId="create-request">{children}</FacultyPortalShell>
        )}
      />
    );
  }

  if (role === 'technician') {
    return (
      <CreateComplaintPage
        portalLabel="Technician Portal"
        pageTitle="Report a Campus Issue"
        pageDescription="Report an issue in any department using text, voice, or photo."
        dashboardPath="/technician/dashboard"
        getDetailPath={() => '/technician/tickets'}
        renderShell={(children) => (
          <TechnicianPortalShell activeNavId="report-issue">{children}</TechnicianPortalShell>
        )}
      />
    );
  }

  return (
    <CreateComplaintPage
      portalLabel="Campus Portal"
      pageTitle="Report a Campus Issue"
      pageDescription="Report an issue using text, voice, or photo and forward it to the right department."
      dashboardPath={role === 'principal' ? '/principal/dashboard' : role === 'hod' || role === 'facility_manager' ? '/department/dashboard' : '/admin/dashboard'}
      getDetailPath={() => '/admin/tickets'}
      renderShell={(children) => (
        <AdminPortalShell activeNavId="report-issue">{children}</AdminPortalShell>
      )}
    />
  );
}
