export class ApiError extends Error {
  constructor(message, { code = 'error', status = 0, requestId = '', fields = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
    this.fields = fields;
  }
}

export function fetchWithTimeout(url, options = {}) {
  const timeout = AbortSignal.timeout(options.timeoutMs || 60_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  return globalThis.fetch(url, { ...options, signal });
}

export function errorText(data, fallback = 'Something went wrong. Please try again.') {
  if (!data) return fallback;
  if (typeof data === 'string') return data.trim() || fallback;
  if (typeof data.error === 'string' && data.error.trim()) return data.error;
  if (data.error && typeof data.error.message === 'string' && data.error.message.trim()) {
    return data.error.message;
  }
  if (typeof data.message === 'string' && data.message.trim()) return data.message;
  return fallback;
}

export function mapStatusToMessage(status, code, serverMessage) {
  if (code === 'offline') return 'You appear to be offline. Check your connection and try again.';
  if (code === 'timeout') return 'The request timed out. Please try again.';
  if (status === 401) return 'Your session expired. Please log in again.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return serverMessage || 'The requested item could not be found.';
  if (status === 409) return serverMessage || 'Another change is already in progress. Please retry.';
  if (status === 429) return serverMessage || 'Too many requests. Please wait a moment and try again.';
  if (status === 400 || status === 422 || code === 'validation') {
    return serverMessage || 'Please check the highlighted fields and try again.';
  }
  if (status >= 500) {
    return 'The server ran into a problem. Please try again in a moment.';
  }
  return serverMessage || 'Something went wrong. Please try again.';
}

export function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  if (!err) return fallback;
  if (err instanceof ApiError) {
    const base = mapStatusToMessage(err.status, err.code, err.message);
    return err.requestId && err.status >= 500 ? `${base} (Ref: ${err.requestId})` : base;
  }
  if (typeof err === 'string') return err === '[object Object]' ? fallback : err;
  const msg = typeof err.message === 'string' ? err.message : '';
  if (!msg || msg === '[object Object]') return fallback;
  if (err.name === 'TimeoutError') return mapStatusToMessage(0, 'timeout');
  if (
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError') ||
    msg.includes('Load failed') ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return mapStatusToMessage(0, 'offline');
  }
  return msg;
}

export async function requestJson(url, options = {}) {
  const timeout = AbortSignal.timeout(options.timeoutMs || 30_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(mapStatusToMessage(0, 'offline'), { code: 'offline', status: 0 });
  }

  let response;
  try {
    response = await fetch(url, { ...options, signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    if (error?.name === 'TimeoutError') {
      throw new ApiError(mapStatusToMessage(0, 'timeout'), { code: 'timeout', status: 0 });
    }
    throw new ApiError(mapStatusToMessage(0, 'offline'), { code: 'offline', status: 0 });
  }

  const data = await response.json().catch(() => ({}));
  const requestId = data?.error?.requestId || response.headers.get('x-request-id') || '';

  if (response.status === 401) {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.dispatchEvent(new CustomEvent('outreach:session-expired'));
    }
    throw new ApiError(mapStatusToMessage(401), {
      code: 'unauthorized',
      status: 401,
      requestId,
    });
  }

  if (!response.ok) {
    const code = data?.error?.code || (response.status >= 500 ? 'server_error' : 'bad_request');
    const serverMsg = errorText(data, '');
    throw new ApiError(mapStatusToMessage(response.status, code, serverMsg), {
      code,
      status: response.status,
      requestId,
      fields: Array.isArray(data?.error?.fields) ? data.error.fields : [],
    });
  }

  return data;
}
