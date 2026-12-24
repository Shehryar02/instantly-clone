export function fetchWithTimeout(url, options = {}) {
  const timeout = AbortSignal.timeout(60_000);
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

export function friendlyError(err, fallback = 'Something went wrong. Please try again.') {
  if (!err) return fallback;
  if (typeof err === 'string') return err === '[object Object]' ? fallback : err;
  const msg = typeof err.message === 'string' ? err.message : '';
  if (!msg || msg === '[object Object]') return fallback;
  if (err.name === 'TimeoutError') return 'The request timed out. Please try again.';
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || msg.includes('Load failed')) {
    return 'Could not reach the server. Check your connection and try again.';
  }
  return msg;
}

export async function requestJson(url, options = {}) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response;
  try {
    response = await fetch(url, { ...options, signal });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(friendlyError(error, 'Could not reach the server. Check your connection and try again.'));
  }

  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.dispatchEvent(new CustomEvent('outreach:session-expired'));
    }
    throw new Error('Your session expired. Please log in again.');
  }

  if (!response.ok) {
    throw new Error(errorText(data, `Request failed (${response.status})`));
  }

  return data;
}
