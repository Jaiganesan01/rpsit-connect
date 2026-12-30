import { CheckCircle2 } from 'lucide-react';

const BENEFITS = [
  {
    title: 'Easier Complaint Submission',
    description:
      'Lower the barrier to reporting problems by supporting text, voice input in familiar languages, and image uploads.',
  },
  {
    title: 'Clear Ownership of Reported Issues',
    description:
      'Every ticket is routed to a responsible department and linked to an active assignee with full assignment history.',
  },
  {
    title: 'Better Department Coordination',
    description:
      'Shared workflows keep facility managers, department heads, and technicians aligned on active priorities.',
  },
  {
    title: 'Transparent Status Updates',
    description:
      'Reporters stay informed at each lifecycle milestone instead of chasing updates across separate channels.',
  },
  {
    title: 'Improved Maintenance Tracking',
    description:
      'Structured resolution notes, supporting evidence, and audit logs build a dependable campus service record.',
  },
  {
    title: 'Data-Driven Administrative Decisions',
    description:
      'Consolidated reporting helps leadership identify recurring infrastructure issues and plan maintenance thoughtfully.',
  },
] as const;

export function BenefitsSection() {
  return (
    <section
      aria-labelledby="benefits-heading"
      className="border-b border-border bg-background py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              Why RPSIT CONNECT
            </p>
            <h2
              id="benefits-heading"
              className="mt-2 text-2xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-3xl"
            >
              Building a More Responsive Campus
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-text-secondary sm:text-base">
              Replacing scattered verbal requests and paper logs with a single accountable workflow benefits everyone on campus.
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:col-span-8">
            {BENEFITS.map((benefit) => (
              <li
                key={benefit.title}
                className="flex items-start gap-3 rounded-lg border border-border bg-surface p-5 shadow-xs"
              >
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-success"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-text-primary">
                    {benefit.title}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-text-secondary">
                    {benefit.description}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
