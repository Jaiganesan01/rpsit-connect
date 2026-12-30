import { StudentNotificationsPage } from '@/features/portal-student/StudentNotificationsPage';
import {
  getTechnicianTicketDetailPath,
  TECHNICIAN_ROUTE_PATHS,
} from './technicianConfig';
import { TechnicianPortalShell } from './TechnicianPortalShell';

export function TechnicianNotificationsPage() {
  return (
    <StudentNotificationsPage
      portalLabel="Technician Portal"
      dashboardPath={TECHNICIAN_ROUTE_PATHS.dashboard}
      getDetailPath={getTechnicianTicketDetailPath}
      renderShell={(children) => (
        <TechnicianPortalShell activeNavId="notifications">{children}</TechnicianPortalShell>
      )}
    />
  );
}
