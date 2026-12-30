import {
  Building2,
  Droplets,
  Network,
  School,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react';

export interface DepartmentDefinition {
  code: string;
  name: string;
  shortDescription: string;
  icon: LucideIcon;
}

/**
 * Centralized initial department definitions aligned with PROJECT_REQUIREMENTS.md §3.
 * Used as the single frontend reference source until live database-backed master data
 * endpoints (`/api/v1/departments`) are connected in Phase 4.
 *
 * Administrators will be able to add, edit, and deactivate departments dynamically.
 */
export const INITIAL_DEPARTMENTS: readonly DepartmentDefinition[] = [
  {
    code: 'WATER_SANITATION',
    name: 'Water & Sanitation',
    shortDescription:
      'Drinking water units, plumbing leaks, water supply issues, and restroom hygiene.',
    icon: Droplets,
  },
  {
    code: 'IT_NETWORK',
    name: 'IT & Network',
    shortDescription:
      'Campus Wi-Fi and LAN connectivity, lab workstations, projectors, and AV points.',
    icon: Network,
  },
  {
    code: 'CLASSROOM_MAINT',
    name: 'Classroom Maintenance',
    shortDescription:
      'Desks, seating, boards, doors, windows, podiums, and everyday classroom fittings.',
    icon: School,
  },
  {
    code: 'HOUSEKEEPING',
    name: 'Housekeeping',
    shortDescription:
      'Scheduled cleaning, spill response, waste collection, and common area upkeep.',
    icon: Sparkles,
  },
  {
    code: 'ELECTRICAL',
    name: 'Electrical',
    shortDescription:
      'Lighting, ceiling fans, power outlets, switches, and electrical distribution faults.',
    icon: Zap,
  },
  {
    code: 'CIVIL_INFRA',
    name: 'Civil & Infrastructure',
    shortDescription:
      'Structural repairs, flooring, roofing, seepage, walkways, and drainage maintenance.',
    icon: Building2,
  },
] as const;

export function getDepartmentSelectOptions() {
  return INITIAL_DEPARTMENTS.map((dept) => ({
    value: dept.code,
    label: dept.name,
  }));
}

export interface AcademicDepartmentOption {
  code: string;
  name: string;
  level: 'UG' | 'PG';
}

export const ACADEMIC_DEPARTMENTS: readonly AcademicDepartmentOption[] = [
  // UG Programs
  { code: 'BE_CSE', name: 'B.E - Computer Science and Engineering', level: 'UG' },
  { code: 'BE_CSE_CS', name: 'B.E - Computer Science and Engineering (Cyber Security)', level: 'UG' },
  { code: 'BE_ECE', name: 'B.E - Electronics and Communication Engineering', level: 'UG' },
  { code: 'BE_EEE', name: 'B.E - Electrical and Electronics Engineering', level: 'UG' },
  { code: 'BE_MECH', name: 'B.E - Mechanical Engineering', level: 'UG' },
  { code: 'BTECH_IT', name: 'B.Tech - Information Technology', level: 'UG' },
  { code: 'BTECH_AIDS', name: 'B.Tech - Artificial Intelligence and Data Science', level: 'UG' },
  { code: 'SH', name: 'Science and Humanities', level: 'UG' },
  // PG Programs
  { code: 'ME_CSE', name: 'M.E - Computer Science and Engineering', level: 'PG' },
  { code: 'ME_VLSI', name: 'M.E - VLSI Design', level: 'PG' },
] as const;

export function getAcademicDepartmentSelectOptions(): Array<{ value: string; label: string }> {
  return ACADEMIC_DEPARTMENTS.map((dept) => ({
    value: dept.code,
    label: `${dept.level} — ${dept.name}`,
  }));
}
