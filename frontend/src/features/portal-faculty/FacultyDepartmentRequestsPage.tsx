import { useAuth } from '@/app/providers';
import { useRouter } from '@/app/router/RouterProvider';
import { ErrorState } from '@/components/feedback';
import { PageHeader } from '@/components/layout';
import { Button } from '@/components/ui';
import { MyComplaintsPage } from '@/features/portal-student/MyComplaintsPage';
import {
  canReadDepartmentRequests,
  canSubmitDepartmentRequest,
  FACULTY_ROUTE_PATHS,
  getFacultyRequestDetailPath,
} from './facultyConfig';
import { FacultyPortalShell } from './FacultyPortalShell';

export function FacultyDepartmentRequestsPage() {
  const { user } = useAuth();
  const { navigate } = useRouter();
  const hasAccess = canReadDepartmentRequests(user?.permissions);

  if (!hasAccess) {
    return (
      <FacultyPortalShell activeNavId="department-requests">
        <PageHeader
          breadcrumbs={[
            { label: 'Faculty & Staff Portal', onClick: () => navigate(FACULTY_ROUTE_PATHS.dashboard) },
            { label: 'Department Requests' },
          ]}
          title="Department Requests"
          description="Access is strictly controlled by backend-assigned department permissions."
        />
        <ErrorState
          title="Permission Required"
          message="Your account does not currently have backend permission (tickets:read:department) to view department-wide requests. Contact your administrator if department visibility is required."
          onRetry={() => navigate(FACULTY_ROUTE_PATHS.myRequests)}
          retryLabel="Go to My Requests"
        />
        <div className="mt-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(FACULTY_ROUTE_PATHS.dashboard)}
          >
            Back to Dashboard
          </Button>
        </div>
      </FacultyPortalShell>
    );
  }

  return (
    <MyComplaintsPage
      portalLabel="Faculty & Staff Portal"
      pageTitle="Department Requests"
      pageDescription="Requests within your assigned department scope as authorized by the backend."
      idColumnLabel="Request ID"
      createLabel="Submit Department Request"
      scope="department"
      showCreateButton={canSubmitDepartmentRequest(user?.permissions)}
      dashboardPath={FACULTY_ROUTE_PATHS.dashboard}
      createPath={FACULTY_ROUTE_PATHS.createRequest}
      getDetailPath={getFacultyRequestDetailPath}
      renderShell={(children) => (
        <FacultyPortalShell activeNavId="department-requests">{children}</FacultyPortalShell>
      )}
    />
  );
}
