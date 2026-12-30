import { ArrowRight, CheckCircle2, Compass, Mic, Route, Sparkles } from 'lucide-react';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { Button } from '@/components/ui';
import { HeroDashboardPreview } from './HeroDashboardPreview';

const HERO_HIGHLIGHTS = [
  { label: 'Voice-Based Reporting', icon: Mic },
  { label: 'AI-Powered Classification', icon: Sparkles },
  { label: 'Smart Department Routing', icon: Route },
  { label: 'Real-Time Status Tracking', icon: CheckCircle2 },
] as const;

export function HeroSection() {
  const { navigate } = useRouter();

  const handleExplore = () => {
    const target = document.getElementById('features');
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.history.replaceState({}, '', '/#features');
  };

  return (
    <section
      id="home"
      aria-labelledby="hero-heading"
      className="relative overflow-hidden border-b border-border bg-surface"
    >
      {/* Subtle architectural dot backdrop */}
      <div
        aria-hidden="true"
        className="landing-grid-bg pointer-events-none absolute inset-0 opacity-35 dark:opacity-15"
      />

      <div className="relative mx-auto max-w-7xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8 lg:py-24">
        <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">
          {/* Left Copy Column */}
          <div className="space-y-6 lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-info-border bg-primary-subtle px-3 py-1 text-xs font-medium text-info-text">
              <span>R P Sarathy Institute of Technology</span>
            </div>

            <div className="space-y-4">
              <h1
                id="hero-heading"
                className="text-3xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-4xl lg:text-[44px] lg:leading-[1.14]"
              >
                Your Campus. Your Voice. Your Solution.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-text-secondary sm:text-[17px]">
                Report campus issues effortlessly with AI-powered voice and image reporting.
                Track every request and stay informed until the issue is resolved.
              </p>
            </div>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center">
              <Button
                variant="primary"
                size="lg"
                rightIcon={<ArrowRight className="h-4 w-4" />}
                onClick={() => navigate(`${APP_ROUTES.login}?intent=report-issue`)}
              >
                Report an Issue
              </Button>
              <Button
                variant="outline"
                size="lg"
                leftIcon={<Compass className="h-4 w-4" />}
                onClick={handleExplore}
              >
                Explore Platform
              </Button>
            </div>

            <ul
              aria-label="Key platform highlights"
              className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-t border-border pt-6 sm:grid-cols-2"
            >
              {HERO_HIGHLIGHTS.map((item) => {
                const Icon = item.icon;
                return (
                  <li
                    key={item.label}
                    className="flex items-center gap-2 text-sm font-medium text-text-primary"
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-primary-subtle text-primary"
                      aria-hidden="true"
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span>{item.label}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right Conceptual Dashboard Column */}
          <div className="lg:col-span-6">
            <HeroDashboardPreview />
          </div>
        </div>
      </div>
    </section>
  );
}
