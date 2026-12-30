import { ArrowLeft, Layers, LockKeyhole, Shield } from 'lucide-react';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui';

export function AuthRouteNotice() {
  const { navigate, search } = useRouter();
  const params = new URLSearchParams(search);
  const intent = params.get('intent');

  const intentLabel =
    intent === 'report-issue'
      ? 'Sign in required before submitting a campus complaint.'
      : intent === 'get-started'
        ? 'Institutional account access will be connected here.'
        : 'Centralized portal authentication route.';

  return (
    <div className="flex min-h-screen flex-col bg-background text-text-primary">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <a
            href={APP_ROUTES.home}
            onClick={(e) => {
              e.preventDefault();
              navigate(APP_ROUTES.home);
            }}
            className="flex items-center gap-2.5 text-text-primary no-underline"
          >
            <span
              className="flex h-8 w-8 items-center justify-center rounded-md bg-navy text-white"
              aria-hidden="true"
            >
              <Shield className="h-4.5 w-4.5" />
            </span>
            <span className="text-sm font-bold tracking-tight text-navy dark:text-text-primary">
              RPSIT CONNECT
            </span>
          </a>

          <Button
            variant="ghost"
            size="sm"
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(APP_ROUTES.home)}
          >
            Back to Home
          </Button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <Card className="w-full max-w-lg">
          <CardHeader className="items-start">
            <Badge variant="primary" icon={<LockKeyhole className="h-3 w-3" />}>
              Authentication Route (/login)
            </Badge>
            <CardTitle className="mt-2 text-lg">Portal Sign-In Coming Soon</CardTitle>
            <CardDescription>{intentLabel}</CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <p className="type-body text-text-secondary">
              Backend-verified authentication (Argon2id password hashing, HttpOnly cookie sessions, CSRF protection, RBAC, and forced first-login password change for staff) is scheduled in the upcoming authentication module.
            </p>
            <p className="type-helper rounded-md border border-border bg-surface-subtle p-3">
              To maintain security integrity, no mock login form or client-side bypass is included on this route.
            </p>

            <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:flex-wrap">
              <Button
                variant="primary"
                className="w-full sm:w-auto"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => navigate(APP_ROUTES.home)}
              >
                Return to Landing Page
              </Button>
              <Button
                variant="outline"
                className="w-full sm:w-auto"
                leftIcon={<Layers className="h-4 w-4" />}
                onClick={() => navigate(APP_ROUTES.designSystem)}
              >
                View Design System
              </Button>
            </div>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
