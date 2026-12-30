export { FacultyDashboardPage } from './FacultyDashboardPage';
export { FacultyProfilePage } from './FacultyProfilePage';
export { FacultyDepartmentRequestsPage } from './FacultyDepartmentRequestsPage';
export {
  FacultyCreateRequestPage,
  FacultyMyRequestsPage,
  FacultyRequestDetailPage,
  FacultyNotificationsPage,
} from './FacultyPages';
export {
  FACULTY_ROUTE_PATHS,
  FACULTY_PERMISSIONS,
  getFacultyRequestDetailPath,
  canReadDepartmentRequests,
  canSubmitDepartmentRequest,
  canPostTicketComment,
} from './facultyConfig';
export type * from './facultyTypes';
