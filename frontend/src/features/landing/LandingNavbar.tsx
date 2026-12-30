import { useEffect, useState } from 'react';
import { Download, Menu, Moon, Sun, X } from 'lucide-react';
import { useTheme } from '@/app/providers';
import { usePwa } from '@/app/pwa';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { BrandLogo, Button } from '@/components/ui';
import { cn } from '@/lib/cn';

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'Departments', href: '#departments' },
] as const;

export function LandingNavbar() {
  const { navigate } = useRouter();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { isStandalone, installApp } = usePwa();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  const handleSectionClick = (hash: string) => {
    setMobileOpen(false);
    const id = hash.slice(1);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      window.history.replaceState({}, '', `/${hash}`);
    } else {
      navigate(`/${hash}`);
    }
  };

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full border-b transition-colors duration-150',
        isScrolled
          ? 'border-border bg-surface/95 backdrop-blur-sm shadow-xs'
          : 'border-border/70 bg-surface',
      )}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Official RPSIT Connect Logo */}
        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            handleSectionClick('#home');
          }}
          className="flex shrink-0 items-center text-text-primary no-underline"
        >
          <BrandLogo
            size="md"
            showText
            title="RPSIT CONNECT"
            subtitle="R P Sarathy Institute of Technology"
          />
        </a>

        {/* Desktop navigation */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-1 lg:flex">
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={(e) => {
                e.preventDefault();
                handleSectionClick(link.href);
              }}
              className="rounded-md px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary"
            >
              {link.label}
            </a>
          ))}
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-2">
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

          <div className="hidden items-center gap-2 sm:flex">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(APP_ROUTES.login)}
            >
              Login
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate(`${APP_ROUTES.login}?intent=get-started`)}
            >
              Get Started
            </Button>
          </div>

          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-expanded={mobileOpen}
            aria-controls="landing-mobile-menu"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            onClick={() => setMobileOpen((prev) => !prev)}
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {/* Mobile Navigation Panel */}
      {mobileOpen && (
        <div
          id="landing-mobile-menu"
          className="border-t border-border bg-surface px-4 pb-5 pt-3 shadow-md lg:hidden"
        >
          <nav aria-label="Mobile navigation" className="flex flex-col space-y-1">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => {
                  e.preventDefault();
                  handleSectionClick(link.href);
                }}
                className="flex min-h-[42px] items-center rounded-md px-3 text-sm font-medium text-text-primary hover:bg-surface-hover"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:hidden">
            <Button
              variant="outline"
              fullWidth
              onClick={() => {
                setMobileOpen(false);
                navigate(APP_ROUTES.login);
              }}
            >
              Login
            </Button>
            <Button
              variant="primary"
              fullWidth
              onClick={() => {
                setMobileOpen(false);
                navigate(`${APP_ROUTES.login}?intent=get-started`);
              }}
            >
              Get Started
            </Button>
            {!isStandalone && (
              <Button
                variant="secondary"
                fullWidth
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => {
                  setMobileOpen(false);
                  void installApp();
                }}
              >
                Install App
              </Button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
