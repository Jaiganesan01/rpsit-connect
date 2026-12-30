import { ArrowLeft, CheckCircle2, Globe, LockKeyhole, Moon, Sun } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n, useTheme } from '@/app/providers';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { BrandLogo, Button } from '@/components/ui';

export interface AuthLayoutProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

const TRUST_POINTS = [
  'Report issues via text, voice, or photo',
  'Smart routing to campus departments',
  'Live status tracking until resolved',
] as const;

export function AuthLayout({ title, subtitle, children, footer }: AuthLayoutProps) {
  const { navigate } = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { language, setLanguage } = useI18n();

  return (
    <div className="min-h-[100dvh] bg-background text-text-primary lg:grid lg:grid-cols-12">
      {/* Left Brand / Enterprise Identity Panel (Desktop/Laptop) */}
      <aside
        aria-label="Platform overview"
        className="relative hidden flex-col justify-between bg-sidebar p-10 text-white lg:col-span-5 lg:flex xl:p-12"
      >
        <div>
          <a
            href={APP_ROUTES.home}
            onClick={(e) => {
              e.preventDefault();
              navigate(APP_ROUTES.home);
            }}
            className="inline-flex items-center text-white no-underline"
          >
            <BrandLogo
              size="lg"
              showText
              tone="dark"
              title="RPSIT CONNECT"
              subtitle="R P Sarathy Institute of Technology"
            />
          </a>

          <div className="mt-14 space-y-4">
            <h2 className="text-2xl font-bold leading-snug tracking-tight text-white xl:text-3xl">
              Welcome to a Better Connected Campus.
            </h2>
            <p className="max-w-md text-sm leading-relaxed text-sidebar-text-muted">
              One Campus. One Platform. Faster Solutions.
            </p>
          </div>

          <ul className="mt-10 space-y-3 border-t border-sidebar-border pt-8">
            {TRUST_POINTS.map((point) => (
              <li
                key={point}
                className="flex items-center gap-2.5 text-sm text-sidebar-text"
              >
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-success"
                  aria-hidden="true"
                />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center gap-2 pt-8 text-xs text-sidebar-text-muted">
          <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>R P Sarathy Institute of Technology</span>
        </div>
      </aside>

      {/* Right Form Workspace */}
      <div className="flex min-h-[100dvh] flex-col lg:col-span-7">
        {/* Compact Top Bar */}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-4 sm:px-6 lg:border-b-0 lg:bg-transparent lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => navigate(APP_ROUTES.home)}
              className="px-2 sm:px-3"
            >
              <span className="hidden sm:inline">Back to Home</span>
              <span className="sm:hidden">Home</span>
            </Button>
          </div>

          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLanguage(language === 'en' ? 'ta' : 'en')}
              aria-label={`Switch language to ${language === 'en' ? 'Tamil' : 'English'}`}
              leftIcon={<Globe className="h-4 w-4" />}
              className="px-2"
            >
              <span className="text-xs font-semibold uppercase">
                {language === 'en' ? 'EN' : 'TA'}
              </span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {resolvedTheme === 'dark' ? (
                <Sun className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <Moon className="h-[18px] w-[18px]" aria-hidden="true" />
              )}
            </Button>
          </div>
        </header>

        {/* Centered Form Card */}
        <main
          id="main-content"
          className="flex flex-1 items-start justify-center px-4 py-6 sm:items-center sm:px-6 sm:py-10 lg:px-8"
        >
          <div className="w-full max-w-xl">
            {/* Mobile Brand Header */}
            <div className="mb-6 lg:hidden">
              <BrandLogo
                size="md"
                showText
                title="RPSIT CONNECT"
                subtitle="One Campus. One Platform. Faster Solutions."
              />
            </div>

            <div className="rounded-xl border border-border bg-surface p-5 shadow-xs sm:p-7">
              <div className="mb-6 space-y-1">
                <h1 className="text-xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-2xl">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-sm leading-relaxed text-text-secondary">{subtitle}</p>
                )}
              </div>

              {children}
            </div>

            {footer && <div className="mt-5 text-center text-xs text-text-secondary">{footer}</div>}
          </div>
        </main>
      </div>
    </div>
  );
}
