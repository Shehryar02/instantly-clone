export function fetchWithTimeout(url, options = {}) {
  const timeout = AbortSignal.timeout(60_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  return globalThis.fetch(url, { ...options, signal });
}

export function errorText(data, fallback) {
  if (!data) return fallback;
  if (typeof data.error === 'string' && data.error) return data.error;
  if (data.error && typeof data.error.message === 'string' && data.error.message) return data.error.message;
  return fallback;
}

export async function requestJson(url, options = {}) {
  const timeout = AbortSignal.timeout(30_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response;
  try { response = await fetch(url, { ...options, signal }); }
  catch (error) {
    if (error.name === 'TimeoutError') throw new Error('Request timed out. Please retry.');
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(errorText(data, `Request failed (${response.status})`));
  return data;
}
