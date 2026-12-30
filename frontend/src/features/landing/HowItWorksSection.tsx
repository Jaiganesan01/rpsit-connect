import {
  Activity,
  CheckCircle2,
  FilePlus2,
  Route,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

interface WorkflowStep {
  number: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

const STEPS: readonly WorkflowStep[] = [
  {
    number: '01',
    title: 'Report the Issue',
    description: 'Submit a complaint using text, voice, or camera evidence.',
    icon: FilePlus2,
  },
  {
    number: '02',
    title: 'AI Understands',
    description:
      'AI analyzes the submitted information and suggests the category for your review.',
    icon: Sparkles,
  },
  {
    number: '03',
    title: 'Department Assignment',
    description:
      'The confirmed complaint is routed to the appropriate campus department.',
    icon: Route,
  },
  {
    number: '04',
    title: 'Track Progress',
    description:
      'Follow updates as the responsible team investigates and works on the issue.',
    icon: Activity,
  },
  {
    number: '05',
    title: 'Resolution & Feedback',
    description: 'Review the completed resolution and share your verification feedback.',
    icon: CheckCircle2,
  },
] as const;

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="scroll-mt-16 border-b border-border bg-surface py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Workflow
          </p>
          <h2
            id="how-it-works-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-3xl"
          >
            From Reporting to Resolution – Made Simple
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary sm:text-base">
            Every ticket follows a structured, auditable lifecycle so nothing slips through the cracks.
          </p>
        </div>

        {/* Desktop horizontal timeline / Mobile vertical timeline */}
        <ol className="relative mt-12 grid grid-cols-1 gap-6 lg:grid-cols-5 lg:gap-4">
          {/* Desktop horizontal connector */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-10 top-6 hidden h-px bg-border-strong lg:block"
          />

          {/* Mobile vertical connector */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-6 start-6 top-6 w-px bg-border-strong lg:hidden"
          />

          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                className="relative flex gap-4 lg:flex-col lg:items-center lg:gap-3 lg:text-center"
              >
                <div className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-primary bg-surface text-primary shadow-xs">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>

                <div className="min-w-0 pt-0.5 lg:pt-1">
                  <span className="font-mono text-[11px] font-semibold tracking-wider text-primary">
                    STEP {step.number}
                  </span>
                  <h3 className="mt-1 text-[15px] font-semibold text-text-primary">
                    {step.title}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                    {step.description}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
