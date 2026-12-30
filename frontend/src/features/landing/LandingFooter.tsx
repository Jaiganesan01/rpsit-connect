import { Download } from 'lucide-react';
import { usePwa } from '@/app/pwa';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { BrandLogo } from '@/components/ui';

const QUICK_LINKS = [
  { label: 'Home', hash: '#home' },
  { label: 'Features', hash: '#features' },
  { label: 'How It Works', hash: '#how-it-works' },
  { label: 'Departments', hash: '#departments' },
  { label: 'About', hash: '#about' },
] as const;

const FEATURE_LINKS = [
  'AI Voice Reporting',
  'Camera-Based Reporting',
  'Smart Complaint Classification',
  'Intelligent Department Routing',
  'Real-Time Tracking',
] as const;

export function LandingFooter() {
  const { navigate } = useRouter();
  const { isStandalone, installApp } = usePwa();

  const handleHash = (hash: string) => {
    const id = hash.slice(1);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.history.replaceState({}, '', `/${hash}`);
    } else {
      navigate(`/${hash}`);
    }
  };

  return (
    <footer className="border-t border-sidebar-border bg-sidebar text-sidebar-text">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-4">
          {/* Brand Column */}
          <div className="space-y-3 sm:col-span-2 lg:col-span-1">
            <BrandLogo size="sm" showText tone="dark" title="RPSIT CONNECT" />
            <p className="text-xs font-medium text-white/90">
              One Campus. One Platform. Faster Solutions.
            </p>
            <p className="text-xs leading-relaxed text-sidebar-text-muted">
              Unified campus complaint, maintenance, and service management platform for R P Sarathy Institute of Technology.
            </p>
          </div>

          {/* Quick Navigation */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Quick Links
            </h3>
            <ul className="mt-3 space-y-2">
              {QUICK_LINKS.map((item) => (
                <li key={item.hash}>
                  <a
                    href={item.hash}
                    onClick={(e) => {
                      e.preventDefault();
                      handleHash(item.hash);
                    }}
                    className="text-sm text-sidebar-text-muted transition-colors hover:text-white"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Platform Features */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Platform Features
            </h3>
            <ul className="mt-3 space-y-2">
              {FEATURE_LINKS.map((label) => (
                <li key={label}>
                  <a
                    href="#features"
                    onClick={(e) => {
                      e.preventDefault();
                      handleHash('#features');
                    }}
                    className="text-sm text-sidebar-text-muted transition-colors hover:text-white"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Access */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-white">
              Platform Access
            </h3>
            <ul className="mt-3 space-y-2">
              <li>
                <a
                  href={APP_ROUTES.login}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(APP_ROUTES.login);
                  }}
                  className="text-sm text-sidebar-text-muted transition-colors hover:text-white"
                >
                  Login
                </a>
              </li>
              <li>
                <a
                  href={`${APP_ROUTES.login}?intent=report-issue`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(`${APP_ROUTES.login}?intent=report-issue`);
                  }}
                  className="text-sm text-sidebar-text-muted transition-colors hover:text-white"
                >
                  Report an Issue
                </a>
              </li>
              <li>
                <a
                  href={APP_ROUTES.designSystem}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(APP_ROUTES.designSystem);
                  }}
                  className="text-sm text-sidebar-text-muted transition-colors hover:text-white"
                >
                  UI Design System
                </a>
              </li>
              {!isStandalone && (
                <li>
                  <button
                    type="button"
                    onClick={() => void installApp()}
                    className="inline-flex items-center gap-1.5 text-sm text-sidebar-text-muted transition-colors hover:text-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Install App</span>
                  </button>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-2 border-t border-sidebar-border pt-6 text-xs text-sidebar-text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>RPSIT CONNECT — R P Sarathy Institute of Technology</p>
          <p>Official policy pages will be linked upon institutional publication.</p>
        </div>
      </div>
    </footer>
  );
}
