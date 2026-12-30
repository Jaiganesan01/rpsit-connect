import {
  Activity,
  Camera,
  Mic,
  Route,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { Card } from '@/components/ui';

interface FeatureItem {
  title: string;
  description: string;
  icon: LucideIcon;
}

const FEATURES: readonly FeatureItem[] = [
  {
    title: 'AI Voice Reporting',
    description:
      'Users can describe campus issues naturally using Tamil, English, or Tanglish voice input for faster reporting.',
    icon: Mic,
  },
  {
    title: 'Camera-Based Reporting',
    description:
      'Capture directly from a device camera or upload supporting images to give maintenance teams clear visual context.',
    icon: Camera,
  },
  {
    title: 'Smart Complaint Classification',
    description:
      'AI suggests the relevant complaint category and priority for user review before final submission—never acting silently.',
    icon: Sparkles,
  },
  {
    title: 'Intelligent Department Routing',
    description:
      'Confirmed complaints are directed to the appropriate campus department with full human override and reassignment support.',
    icon: Route,
  },
  {
    title: 'Real-Time Tracking',
    description:
      'Follow every stage of a complaint lifecycle from initial submission and assignment through resolution and verification.',
    icon: Activity,
  },
  {
    title: 'Transparent Management',
    description:
      'Authorized administrators and department heads can monitor tickets, team workload, and resolution progress responsibly.',
    icon: ShieldCheck,
  },
] as const;

export function FeaturesSection() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="scroll-mt-16 border-b border-border bg-background py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Platform Capabilities
          </p>
          <h2
            id="features-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-3xl"
          >
            Everything Your Campus Needs, In One Place
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary sm:text-base">
            Designed around practical reporting workflows, clear human oversight, and role-appropriate visibility across the entire institution.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Card
                key={feature.title}
                padding="lg"
                className="group flex flex-col transition-colors duration-150 hover:border-primary/50"
              >
                <span
                  className="flex h-11 w-11 items-center justify-center rounded-md border border-info-border bg-primary-subtle text-primary transition-colors duration-150 group-hover:bg-primary group-hover:text-white group-hover:border-primary"
                  aria-hidden="true"
                >
                  <Icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-text-primary">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-text-secondary">
                  {feature.description}
                </p>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
