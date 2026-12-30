import type { LucideIcon } from 'lucide-react';
import type { UserRole } from './domain';

export interface NavItemConfig {
  id: string;
  labelKey: string;
  fallbackLabel: string;
  href: string;
  icon: LucideIcon;
  badgeCount?: number;
  requiredPermission?: string;
}

export interface NavSectionConfig {
  id: string;
  headingKey?: string;
  fallbackHeading?: string;
  items: NavItemConfig[];
}

export interface RoleNavigationConfig {
  role: UserRole;
  sections: NavSectionConfig[];
}
