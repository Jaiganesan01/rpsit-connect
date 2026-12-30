import { useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button, Input } from '@/components/ui';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';

export interface MfaVerificationPanelProps {
  methods: Array<'totp' | 'email_otp'>;
  expiresInSeconds?: number;
  isSubmitting: boolean;
  bannerCode?: AuthBannerCode;
  requestId?: string;
  onVerify: (code: string) => void;
  onCancel: () => void;
}

export function MfaVerificationPanel({
  methods,
  expiresInSeconds,
  isSubmitting,
  bannerCode,
  requestId,
  onVerify,
  onCancel,
}: MfaVerificationPanelProps) {
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = code.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      setFieldError('Enter the 6-digit verification code.');
      return;
    }
    setFieldError(undefined);
    onVerify(cleaned);
  };

  const methodText = methods.includes('totp')
    ? 'authenticator app'
    : 'registered institutional email';

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex items-start gap-2.5 rounded-md border border-info-border bg-primary-subtle/70 p-3 text-xs text-info-text">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p className="leading-relaxed">
          Two-factor verification is required for this account. Enter the 6-digit code from your {methodText}.
          {expiresInSeconds !== undefined && expiresInSeconds > 0
            ? ` Challenge expires in approximately ${Math.max(1, Math.ceil(expiresInSeconds / 60))} minute(s).`
            : ''}
        </p>
      </div>

      {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

      <Input
        label="6-Digit Verification Code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        placeholder="000000"
        value={code}
        onChange={(e) => {
          setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
          if (fieldError) setFieldError(undefined);
        }}
        error={fieldError}
        className="font-mono text-base tracking-[0.35em]"
        required
      />

      <div className="flex flex-col gap-2 pt-1 sm:flex-row-reverse">
        <Button type="submit" fullWidth isLoading={isSubmitting}>
          Verify &amp; Continue
        </Button>
        <Button
          type="button"
          variant="outline"
          fullWidth
          disabled={isSubmitting}
          onClick={onCancel}
        >
          Cancel Sign-In
        </Button>
      </div>
    </form>
  );
}
