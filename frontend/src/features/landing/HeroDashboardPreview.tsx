import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  Route,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { PriorityBadge, TicketStatusBadge } from '@/components/data-display';
import { Badge, Card } from '@/components/ui';

/**
 * Conceptual UI preview illustrating the RPSIT CONNECT workspace structure.
 * Deliberately contains ZERO fabricated ticket counts, college building names,
 * staff identities, or invented institutional performance statistics.
 */
export function HeroDashboardPreview() {
  return (
    <figure
      aria-label="Conceptual preview of the RPSIT CONNECT complaint management interface"
      className="relative"
    >
      <Card className="overflow-hidden border-border-strong shadow-lg">
        {/* Mock Application Top Chrome */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-navy px-4 py-2.5 text-white">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-2.5 w-2.5 rounded-full bg-white/25" aria-hidden="true" />
            <span className="flex h-2.5 w-2.5 rounded-full bg-white/25" aria-hidden="true" />
            <span className="flex h-2.5 w-2.5 rounded-full bg-white/25" aria-hidden="true" />
            <span className="ms-2 text-xs font-medium text-white/90 truncate">
              RPSIT CONNECT Workspace
            </span>
          </div>
          <span className="shrink-0 rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white/90">
            Conceptual Preview
          </span>
        </div>

        {/* Workspace Content */}
        <div className="grid grid-cols-1 bg-background sm:grid-cols-[120px_1fr]">
          {/* Slim Conceptual Sidebar */}
          <div className="hidden border-e border-border bg-surface-subtle p-3 sm:block">
            <div className="space-y-1.5">
              <div className="rounded-sm bg-primary px-2.5 py-1.5 text-[11px] font-medium text-white">
                Overview
              </div>
              <div className="rounded-sm px-2.5 py-1.5 text-[11px] font-medium text-text-secondary">
                Report Issue
              </div>
              <div className="rounded-sm px-2.5 py-1.5 text-[11px] font-medium text-text-secondary">
                My Tickets
              </div>
              <div className="rounded-sm px-2.5 py-1.5 text-[11px] font-medium text-text-secondary">
                Routing Queue
              </div>
              <div className="rounded-sm px-2.5 py-1.5 text-[11px] font-medium text-text-secondary">
                Audit Trail
              </div>
            </div>
          </div>

          {/* Main Preview Area */}
          <div className="space-y-3.5 p-4">
            {/* Multi-Modal Intake Strip */}
            <div className="rounded-md border border-border bg-surface p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
                  <span className="text-xs font-semibold text-text-primary">
                    Multi-Modal Complaint Intake
                  </span>
                </div>
                <Badge variant="primary">User review required</Badge>
              </div>

              <div className="mt-2.5 grid grid-cols-1 gap-2 min-[380px]:grid-cols-3">
                <div className="flex items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-subtle px-2 py-2 text-[11px] font-medium text-text-secondary">
                  <Mic className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Voice (EN/TA)</span>
                </div>
                <div className="flex items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-subtle px-2 py-2 text-[11px] font-medium text-text-secondary">
                  <Camera className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Camera</span>
                </div>
                <div className="flex items-center justify-center gap-1.5 rounded-sm border border-border bg-surface-subtle px-2 py-2 text-[11px] font-medium text-text-secondary">
                  <ClipboardCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Confirm</span>
                </div>
              </div>
            </div>

            {/* Illustrative Ticket Lifecycle Rows */}
            <div className="overflow-hidden rounded-md border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border bg-surface-subtle px-3 py-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Lifecycle Stages (Illustrative)
                </span>
                <Route className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              </div>

              <div className="divide-y divide-border">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-primary">
                      Issue draft reviewed &amp; suggested route
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      AI classification with human override
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <PriorityBadge priority="high" />
                    <TicketStatusBadge status="ai_classified" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-primary">
                      Assigned maintenance team update
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      Ownership &amp; status history logged
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <PriorityBadge priority="medium" />
                    <TicketStatusBadge status="in_progress" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-text-primary">
                      Resolution notes &amp; verification
                    </p>
                    <p className="text-[11px] text-text-secondary">
                      Reporter feedback before closure
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <TicketStatusBadge status="verified_closed" />
                  </div>
                </div>
              </div>
            </div>

            {/* Governance Assurance Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-success-border bg-success-subtle px-3 py-2 text-[11px] text-success-text">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Role-scoped access &amp; audit trail
              </span>
              <span className="inline-flex items-center gap-1 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Tracked to closure
              </span>
            </div>
          </div>
        </div>
      </Card>

      <figcaption className="mt-2.5 text-center text-[11px] text-text-muted">
        Illustrative interface concept — no live tickets or institutional metrics shown.
      </figcaption>
    </figure>
  );
}
