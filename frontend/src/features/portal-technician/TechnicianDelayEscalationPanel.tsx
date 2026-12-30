import { useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowUpRight } from 'lucide-react';
import { useToast } from '@/app/providers';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Textarea,
} from '@/components/ui';
import { ApiError } from '@/services/apiClient';
import { technicianApi } from '@/services/technicianApi';
import { validateDelayReportInput } from './technicianConfig';

export interface TechnicianDelayEscalationPanelProps {
  ticketId: string;
  canRequestEscalation: boolean;
}

export function TechnicianDelayEscalationPanel({
  ticketId,
  canRequestEscalation,
}: TechnicianDelayEscalationPanelProps) {
  const { addToast } = useToast();

  // Delay report form
  const [delayReason, setDelayReason] = useState('');
  const [requiredMaterials, setRequiredMaterials] = useState('');
  const [technicalIssue, setTechnicalIssue] = useState('');
  const [needsSupport, setNeedsSupport] = useState(false);
  const [expectedNextAction, setExpectedNextAction] = useState('');
  const [delayErrors, setDelayErrors] = useState<Record<string, string>>({});
  const [isReportingDelay, setIsReportingDelay] = useState(false);

  // Escalation form (requires backend authorization)
  const [escalationReason, setEscalationReason] = useState('');
  const [requestedAction, setRequestedAction] = useState('');
  const [isEscalating, setIsEscalating] = useState(false);

  const handleDelaySubmit = async (event: FormEvent) => {
    event.preventDefault();
    const errs = validateDelayReportInput({ delayReason, expectedNextAction });
    setDelayErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setIsReportingDelay(true);
    try {
      await technicianApi.reportDelay(ticketId, {
        delay_reason: delayReason.trim(),
        required_materials: requiredMaterials.trim() || undefined,
        technical_issue: technicalIssue.trim() || undefined,
        needs_additional_support: needsSupport,
        expected_next_action: expectedNextAction.trim(),
      });
      setDelayReason('');
      setRequiredMaterials('');
      setTechnicalIssue('');
      setNeedsSupport(false);
      setExpectedNextAction('');
      addToast({ title: 'Delay report submitted for review', variant: 'warning' });
    } catch (err) {
      addToast({
        title: 'Could not submit delay report',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsReportingDelay(false);
    }
  };

  const handleEscalationSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (escalationReason.trim().length < 10 || !requestedAction.trim()) {
      addToast({
        title: 'Escalation details required',
        description: 'Enter a clear reason (10+ chars) and requested action.',
        variant: 'warning',
      });
      return;
    }

    setIsEscalating(true);
    try {
      await technicianApi.requestEscalation(ticketId, {
        reason: escalationReason.trim(),
        requested_action: requestedAction.trim(),
      });
      setEscalationReason('');
      setRequestedAction('');
      addToast({
        title: 'Escalation request sent',
        description: 'Subject to Facility Manager / HOD review and approval.',
        variant: 'info',
      });
    } catch (err) {
      addToast({
        title: 'Could not request escalation',
        description: err instanceof ApiError ? err.message : 'Please try again.',
        variant: 'error',
      });
    } finally {
      setIsEscalating(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
            Report Delay / Blocker
          </CardTitle>
          <CardDescription>
            Document missing materials, technical blockers, or required support. Does not reassign the ticket automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={(e) => void handleDelaySubmit(e)} noValidate className="space-y-3">
            <Textarea
              label="Delay Reason"
              placeholder="Explain why resolution is delayed..."
              value={delayReason}
              disabled={isReportingDelay}
              onChange={(e) => {
                setDelayReason(e.target.value);
                setDelayErrors((prev) => ({ ...prev, delayReason: '' }));
              }}
              error={delayErrors.delayReason}
              rows={3}
              required
            />
            <Input
              label="Required Materials / Spare Parts (Optional)"
              placeholder="e.g., replacement component details"
              value={requiredMaterials}
              disabled={isReportingDelay}
              onChange={(e) => setRequiredMaterials(e.target.value)}
            />
            <Input
              label="Technical Issue Summary (Optional)"
              placeholder="Brief technical diagnosis"
              value={technicalIssue}
              disabled={isReportingDelay}
              onChange={(e) => setTechnicalIssue(e.target.value)}
            />
            <Checkbox
              label="Additional technician / specialist support needed"
              checked={needsSupport}
              disabled={isReportingDelay}
              onChange={(e) => setNeedsSupport(e.target.checked)}
            />
            <Input
              label="Expected Next Action"
              placeholder="Next scheduled step"
              value={expectedNextAction}
              disabled={isReportingDelay}
              onChange={(e) => {
                setExpectedNextAction(e.target.value);
                setDelayErrors((prev) => ({ ...prev, expectedNextAction: '' }));
              }}
              error={delayErrors.expectedNextAction}
              required
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              isLoading={isReportingDelay}
            >
              Submit Delay Report
            </Button>
          </form>
        </CardContent>
      </Card>

      {canRequestEscalation && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ArrowUpRight className="h-4 w-4 text-danger" aria-hidden="true" />
              Request Escalation
            </CardTitle>
            <CardDescription>
              Escalation requests are reviewed by your Facility Manager or HOD. Tickets are never reassigned automatically without backend approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleEscalationSubmit(e)} noValidate className="space-y-3">
              <Textarea
                label="Reason for Escalation"
                placeholder="Describe why this ticket requires manager/HOD intervention..."
                value={escalationReason}
                disabled={isEscalating}
                onChange={(e) => setEscalationReason(e.target.value)}
                rows={4}
                required
              />
              <Input
                label="Requested Action"
                placeholder="e.g., specialist team review, vendor approval"
                value={requestedAction}
                disabled={isEscalating}
                onChange={(e) => setRequestedAction(e.target.value)}
                required
              />
              <Button
                type="submit"
                variant="danger"
                size="sm"
                isLoading={isEscalating}
              >
                Submit Escalation Request
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
