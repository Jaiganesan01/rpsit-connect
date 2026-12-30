import { useState, type FormEvent } from 'react';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useRouter } from '@/app/router/RouterProvider';
import { Button, Input, Select } from '@/components/ui';
import { getAcademicDepartmentSelectOptions } from '@/data/departments';
import { ApiError } from '@/services/apiClient';
import { authApi } from '@/services/authApi';
import {
  ACADEMIC_YEAR_OPTIONS,
  AUTH_ROUTES,
  evaluatePasswordPolicy,
  mapApiErrorCodeToBanner,
} from './authConfig';
import { AuthLayout } from './AuthLayout';
import { AuthStateBanner } from './AuthStateBanner';
import type { AuthBannerCode } from './authTypes';
import { PasswordInput } from './PasswordInput';
import { PasswordPolicyChecklist } from './PasswordPolicyChecklist';

const DEPARTMENT_OPTIONS = getAcademicDepartmentSelectOptions();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function StudentRegisterPage() {
  const { navigate } = useRouter();
  const [registerNumber, setRegisterNumber] = useState('');
  const [collegeEmail, setCollegeEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [departmentCode, setDepartmentCode] = useState('');
  const [academicYear, setAcademicYear] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bannerCode, setBannerCode] = useState<AuthBannerCode | undefined>();
  const [requestId, setRequestId] = useState<string | undefined>();
  const [submittedMessage, setSubmittedMessage] = useState<string | undefined>();
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  const clearError = (key: string) => {
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string | undefined> = {};

    const cleanRegNo = registerNumber.trim().toUpperCase();
    const cleanEmail = collegeEmail.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (!cleanRegNo) nextErrors.registerNumber = 'Enter your student register number.';
    if (!cleanEmail) nextErrors.collegeEmail = 'Enter your official college email.';
    else if (!EMAIL_PATTERN.test(cleanEmail)) nextErrors.collegeEmail = 'Enter a valid email address.';
    if (!cleanName) nextErrors.fullName = 'Enter your full name.';
    if (!departmentCode) nextErrors.departmentCode = 'Select your department.';
    if (!academicYear) nextErrors.academicYear = 'Select your academic year.';
    if (!evaluatePasswordPolicy(password).isValid) {
      nextErrors.password = 'Password does not meet all security requirements.';
    }
    if (confirmPassword !== password) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    setBannerCode(undefined);
    setRequestId(undefined);
    setIsSubmitting(true);

    try {
      const response = await authApi.registerStudent({
        register_number: cleanRegNo,
        college_email: cleanEmail,
        full_name: cleanName,
        department_code: departmentCode,
        academic_year: academicYear,
        password,
      });
      setSubmittedMessage(response.data.message);
    } catch (err) {
      if (err instanceof ApiError) {
        setBannerCode(mapApiErrorCodeToBanner(err.code, err.status));
        setRequestId(err.requestId);
      } else {
        setBannerCode('network_error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Student Registration"
      subtitle="Submit your details for verification against authorized college records."
    >
      {submittedMessage ? (
        <div className="space-y-4">
          <AuthStateBanner
            tone="success"
            title="Registration request received"
            message={submittedMessage}
          />
          <Button
            variant="primary"
            fullWidth
            leftIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => navigate(`${AUTH_ROUTES.login}?portal=student`)}
          >
            Back to Student Login
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-md border border-info-border bg-primary-subtle/70 p-3 text-xs text-info-text">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="leading-relaxed">
              Submitting this form does not automatically activate an account. The backend must verify your register number and institutional email against authorized RPSIT records.
            </p>
          </div>

          {bannerCode && <AuthStateBanner code={bannerCode} requestId={requestId} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Register Number"
              value={registerNumber}
              disabled={isSubmitting}
              onChange={(e) => {
                setRegisterNumber(e.target.value);
                clearError('registerNumber');
              }}
              placeholder="Student register number"
              error={errors.registerNumber}
              required
            />
            <Input
              label="Full Name"
              autoComplete="name"
              value={fullName}
              disabled={isSubmitting}
              onChange={(e) => {
                setFullName(e.target.value);
                clearError('fullName');
              }}
              placeholder="Full name"
              error={errors.fullName}
              required
            />
          </div>

          <Input
            label="Official College Email"
            type="email"
            autoComplete="email"
            value={collegeEmail}
            disabled={isSubmitting}
            onChange={(e) => {
              setCollegeEmail(e.target.value);
              clearError('collegeEmail');
            }}
            placeholder="name@college-domain"
            error={errors.collegeEmail}
            required
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Department"
              placeholder="Select department"
              options={DEPARTMENT_OPTIONS}
              value={departmentCode}
              disabled={isSubmitting}
              onChange={(e) => {
                setDepartmentCode(e.target.value);
                clearError('departmentCode');
              }}
              error={errors.departmentCode}
              required
            />
            <Select
              label="Academic Year"
              placeholder="Select year"
              options={[...ACADEMIC_YEAR_OPTIONS]}
              value={academicYear}
              disabled={isSubmitting}
              onChange={(e) => {
                setAcademicYear(e.target.value);
                clearError('academicYear');
              }}
              error={errors.academicYear}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <PasswordInput
              label="Password"
              autoComplete="new-password"
              value={password}
              disabled={isSubmitting}
              onChange={(e) => {
                setPassword(e.target.value);
                clearError('password');
              }}
              placeholder="Create a strong password"
              error={errors.password}
              required
            />
            <PasswordInput
              label="Confirm Password"
              autoComplete="new-password"
              value={confirmPassword}
              disabled={isSubmitting}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                clearError('confirmPassword');
              }}
              placeholder="Re-enter password"
              error={errors.confirmPassword}
              required
            />
          </div>

          <PasswordPolicyChecklist
            password={password}
            confirmPassword={confirmPassword}
            showMatch
          />

          <Button type="submit" fullWidth size="lg" isLoading={isSubmitting}>
            Submit Registration Request
          </Button>

          <p className="text-center text-xs text-text-secondary">
            Already have an account?{' '}
            <a
              href={`${AUTH_ROUTES.login}?portal=student`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`${AUTH_ROUTES.login}?portal=student`);
              }}
              className="font-medium text-primary hover:underline"
            >
              Sign in here
            </a>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
