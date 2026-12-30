import { useAuth } from '@/app/providers';
import { ComplaintDetailPage } from '@/features/portal-student/ComplaintDetailPage';
import { CreateComplaintPage } from '@/features/portal-student/CreateComplaintPage';
import { MyComplaintsPage } from '@/features/portal-student/MyComplaintsPage';
import { StudentNotificationsPage } from '@/features/portal-student/StudentNotificationsPage';
import {
  canSubmitDepartmentRequest,
  FACULTY_ROUTE_PATHS,
  getFacultyRequestDetailPath,
} from './facultyConfig';
import { FacultyPortalShell } from './FacultyPortalShell';
import { FacultyTicketCommentsPanel } from './FacultyTicketCommentsPanel';

const FACULTY_REQUEST_EXAMPLES = [
  'Classroom projector not working',
  'Faculty room internet issue',
  'Electrical maintenance',
  'Water supply issue',
  'Classroom fan or lighting issue',
  'Lab computer maintenance',
] as const;

export function FacultyCreateRequestPage() {
  const { user } = useAuth();
  const allowDeptToggle = canSubmitDepartmentRequest(user?.permissions);

  return (
    <CreateComplaintPage
      portalLabel="Faculty & Staff Portal"
      pageTitle="Create Service Request"
      pageDescription="Submit classroom, lab, or workplace maintenance requests using text, voice, or camera evidence."
      titleLabel="Request Title"
      submitButtonLabel="Submit Service Request"
      guidanceExamples={FACULTY_REQUEST_EXAMPLES}
      allowDepartmentRequestToggle={allowDeptToggle}
      dashboardPath={FACULTY_ROUTE_PATHS.dashboard}
      getDetailPath={getFacultyRequestDetailPath}
      renderShell={(children) => (
        <FacultyPortalShell activeNavId="create-request">{children}</FacultyPortalShell>
      )}
    />
  );
}

export function FacultyMyRequestsPage() {
  return (
    <MyComplaintsPage
      portalLabel="Faculty & Staff Portal"
      pageTitle="My Requests"
      pageDescription="View and track service requests submitted from your account."
      idColumnLabel="Request ID"
      createLabel="Create Service Request"
      scope="own"
      dashboardPath={FACULTY_ROUTE_PATHS.dashboard}
      createPath={FACULTY_ROUTE_PATHS.createRequest}
      getDetailPath={getFacultyRequestDetailPath}
      renderShell={(children) => (
        <FacultyPortalShell activeNavId="my-requests">{children}</FacultyPortalShell>
      )}
    />
  );
}

export function FacultyRequestDetailPage({ ticketId }: { ticketId: string }) {
  return (
    <ComplaintDetailPage
      ticketId={ticketId}
      portalLabel="Faculty & Staff Portal"
      listLabel="My Requests"
      detailFallbackLabel="Request Details"
      idLabel="Request ID"
      dashboardPath={FACULTY_ROUTE_PATHS.dashboard}
      listPath={FACULTY_ROUTE_PATHS.myRequests}
      extraContent={(ticket) => <FacultyTicketCommentsPanel ticketId={ticket.id} />}
      renderShell={(children) => (
        <FacultyPortalShell activeNavId="my-requests">{children}</FacultyPortalShell>
      )}
    />
  );
}

export function FacultyNotificationsPage() {
  return (
    <StudentNotificationsPage
      portalLabel="Faculty & Staff Portal"
      dashboardPath={FACULTY_ROUTE_PATHS.dashboard}
      getDetailPath={getFacultyRequestDetailPath}
      renderShell={(children) => (
        <FacultyPortalShell activeNavId="notifications">{children}</FacultyPortalShell>
      )}
    />
  );
}
