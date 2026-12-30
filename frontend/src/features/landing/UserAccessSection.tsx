import {
  Briefcase,
  Building,
  GraduationCap,
  Landmark,
  Settings,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { Card } from '@/components/ui';

interface UserGroupInfo {
  title: string;
  description: string;
  icon: LucideIcon;
}

const USER_GROUPS: readonly UserGroupInfo[] = [
  {
    title: 'Students',
    description:
      'Report campus issues quickly via text, voice, or photo, follow ticket status updates, verify resolutions, and share feedback.',
    icon: GraduationCap,
  },
  {
    title: 'Faculty & Staff',
    description:
      'Log classroom, lab, and workplace maintenance requests alongside everyday campus concerns with transparent tracking.',
    icon: Briefcase,
  },
  {
    title: 'Technicians',
    description:
      'View assigned work queues, record progress notes, upload resolution evidence, and close assigned tasks responsibly.',
    icon: Wrench,
  },
  {
    title: 'Department Heads',
    description:
      'Oversee incoming departmental complaints, coordinate assignments, handle escalations, and review team progress.',
    icon: Building,
  },
  {
    title: 'Administrators',
    description:
      'Configure departments, categories, locations, staff provisioning, role permissions, and system-wide audit governance.',
    icon: Settings,
  },
  {
    title: 'Principal',
    description:
      'Maintain campus-wide executive oversight across operations, service accountability, escalations, and institutional reports.',
    icon: Landmark,
  },
] as const;

export function UserAccessSection() {
  return (
    <section
      id="about"
      aria-labelledby="user-access-heading"
      className="scroll-mt-16 border-b border-border bg-surface py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Role-Based Access
          </p>
          <h2
            id="user-access-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-3xl"
          >
            One Platform for the Entire Campus
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary sm:text-base">
            Every stakeholder accesses only the tools relevant to their role, enforced on the backend for institutional security and clarity.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {USER_GROUPS.map((group) => {
            const Icon = group.icon;
            return (
              <Card key={group.title} padding="md" className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-subtle text-primary"
                    aria-hidden="true"
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <h3 className="text-[15px] font-semibold text-text-primary">
                    {group.title}
                  </h3>
                </div>
                <p className="text-sm leading-relaxed text-text-secondary">
                  {group.description}
                </p>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
