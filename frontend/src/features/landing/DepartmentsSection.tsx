import { Card } from '@/components/ui';
import { INITIAL_DEPARTMENTS } from '@/data/departments';

export function DepartmentsSection() {
  return (
    <section
      id="departments"
      aria-labelledby="departments-heading"
      className="scroll-mt-16 border-b border-border bg-background py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Service Units
          </p>
          <h2
            id="departments-heading"
            className="mt-2 text-2xl font-bold tracking-tight text-navy dark:text-text-primary sm:text-3xl"
          >
            Connected Campus Departments
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-text-secondary sm:text-base">
            Initial operational departments configured at launch. Administrators can expand categories and add new departments as campus needs evolve.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {INITIAL_DEPARTMENTS.map((dept) => {
            const Icon = dept.icon;
            return (
              <Card
                key={dept.code}
                padding="md"
                className="flex items-start gap-4 transition-colors duration-150 hover:border-border-strong"
              >
                <span
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-navy-subtle text-navy dark:text-primary"
                  aria-hidden="true"
                >
                  <Icon className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-semibold text-text-primary">
                    {dept.name}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
                    {dept.shortDescription}
                  </p>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </section>
  );
}
