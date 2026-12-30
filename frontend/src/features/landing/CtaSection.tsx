import { ArrowRight } from 'lucide-react';
import { APP_ROUTES, useRouter } from '@/app/router/RouterProvider';
import { Button } from '@/components/ui';

export function CtaSection() {
  const { navigate } = useRouter();

  return (
    <section aria-labelledby="cta-heading" className="bg-navy py-16 text-white sm:py-20">
      <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
        <h2
          id="cta-heading"
          className="text-2xl font-bold tracking-tight sm:text-3xl lg:text-4xl"
        >
          Make Your Campus Better, One Report at a Time.
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-white/80">
          Join a connected campus environment where every reported issue can be tracked and managed responsibly.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button
            variant="primary"
            size="lg"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate(`${APP_ROUTES.login}?intent=get-started`)}
          >
            Get Started
          </Button>
          <button
            type="button"
            onClick={() => navigate(APP_ROUTES.login)}
            className="inline-flex min-h-[44px] items-center justify-center rounded-md border border-white/25 px-5 py-2.5 text-[15px] font-medium text-white transition-colors hover:bg-white/10 cursor-pointer"
          >
            Sign in to Portal
          </button>
        </div>
      </div>
    </section>
  );
}
