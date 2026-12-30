import type {
  ApiErrorDetail,
  ApiErrorEnvelope,
  ApiSuccessEnvelope,
} from '@/features/auth/authTypes';
import type { PaginationMeta } from '@/types/domain';

export interface PaginatedSuccessEnvelope<T> extends ApiSuccessEnvelope<T> {
  pagination: PaginationMeta;
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_COOKIE_NAME = 'rpsit_csrf_token';

/**
 * Resolves the configured backend API base URL.
 * Contains ONLY public non-secret configuration.
 */
export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return '/api/v1';
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
    this.requestId = params.requestId;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const cookies = document.cookie.split(';');
  for (const part of cookies) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

function getCsrfToken(): string | null {
  const fromCookie = readCookie(CSRF_COOKIE_NAME);
  if (fromCookie) return fromCookie;
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(CSRF_COOKIE_NAME) : null;
  } catch {
    return null;
  }
}

function syncCsrfFromResponse(response: Response, path: string): void {
  try {
    if (typeof window === 'undefined') return;
    if (path.startsWith('/auth/logout') || response.status === 401) {
      window.sessionStorage.removeItem(CSRF_COOKIE_NAME);
      return;
    }
    const headerToken = response.headers.get('X-CSRF-Token');
    if (headerToken) {
      window.sessionStorage.setItem(CSRF_COOKIE_NAME, headerToken);
    }
  } catch {
    // Ignore storage errors in restricted browser contexts
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Shared typed REST API client aligned with API_CONTRACTS.md:
 * - Always sends HttpOnly session cookies (`credentials: 'include'`).
 * - Attaches double-submit `X-CSRF-Token` header on state-changing requests.
 * - Normalizes error envelopes and offline/network failures cleanly.
 * - Never logs request payloads, passwords, or tokens.
 */
export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessEnvelope<T>> {
  const method = options.method ?? 'GET';
  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No internet connection. Please reconnect and try again.',
    });
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (STATE_CHANGING_METHODS.has(method)) {
    const csrfToken = getCsrfToken();
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'include',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the server. Please verify your connection and try again.',
    });
  }

  syncCsrfFromResponse(response, path);
  const requestId = response.headers.get('X-Request-ID') ?? undefined;
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const errorBody = (await response.json()) as Partial<ApiErrorEnvelope>;
        if (errorBody?.error?.code) {
          throw new ApiError({
            status: response.status,
            code: errorBody.error.code,
            message: errorBody.error.message || 'Request could not be completed.',
            details: errorBody.error.details,
            requestId: errorBody.error.request_id ?? requestId,
          });
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    throw new ApiError({
      status: response.status,
      code:
        response.status === 404 || response.status === 502 || response.status === 503
          ? 'BACKEND_UNAVAILABLE'
          : 'INTERNAL_ERROR',
      message: 'The service could not complete this request right now.',
      requestId,
    });
  }

  if (!isJson) {
    throw new ApiError({
      status: response.status,
      code: 'BACKEND_UNAVAILABLE',
      message: 'Unexpected non-JSON response received from server.',
      requestId,
    });
  }

  return (await response.json()) as ApiSuccessEnvelope<T>;
}

/**
 * Multipart upload helper preserving HttpOnly cookies and X-CSRF-Token.
 * Leaves Content-Type unset so the browser attaches the correct multipart boundary.
 */
export async function apiUpload<T>(
  path: string,
  formData: FormData,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<T>> {
  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No internet connection. Please reconnect and try again.',
    });
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  const csrfToken = getCsrfToken();
  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: formData,
      signal,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the server. Please verify your connection and try again.',
    });
  }

  syncCsrfFromResponse(response, path);
  const requestId = response.headers.get('X-Request-ID') ?? undefined;
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    if (isJson) {
      try {
        const errorBody = (await response.json()) as Partial<ApiErrorEnvelope>;
        if (errorBody?.error?.code) {
          throw new ApiError({
            status: response.status,
            code: errorBody.error.code,
            message: errorBody.error.message || 'Upload could not be completed.',
            details: errorBody.error.details,
            requestId: errorBody.error.request_id ?? requestId,
          });
        }
      } catch (err) {
        if (err instanceof ApiError) throw err;
      }
    }

    throw new ApiError({
      status: response.status,
      code:
        response.status === 404 || response.status === 502 || response.status === 503
          ? 'BACKEND_UNAVAILABLE'
          : response.status === 413
            ? 'FILE_TOO_LARGE'
            : 'INTERNAL_ERROR',
      message:
        response.status === 413
          ? 'The selected file exceeds the server upload limit.'
          : 'The service could not process this upload right now.',
      requestId,
    });
  }

  if (!isJson) {
    throw new ApiError({
      status: response.status,
      code: 'BACKEND_UNAVAILABLE',
      message: 'Unexpected non-JSON response received from server.',
      requestId,
    });
  }

  return (await response.json()) as ApiSuccessEnvelope<T>;
}

/**
 * Helper for paginated GET endpoints returning `{ data, pagination, meta }`.
 */
export async function apiRequestPaginated<T>(
  path: string,
  options: Omit<ApiRequestOptions, 'body'> = {},
): Promise<PaginatedSuccessEnvelope<T>> {
  return (await apiRequest<T>(path, options)) as PaginatedSuccessEnvelope<T>;
}
