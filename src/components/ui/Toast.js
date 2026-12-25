'use client';

import { toast } from 'sonner';
import { friendlyError } from '@/lib/api/client';

export function resolveToastMethod(type) {
  if (type === 'ok' || type === 'success') return 'success';
  if (type === 'info') return 'info';
  if (type === 'warn' || type === 'warning') return 'warning';
  return 'error';
}

export function notify(type, message) {
  const method = resolveToastMethod(type);
  const fallback = method === 'error' ? 'Something went wrong.' : 'Done.';
  const text = friendlyError(message, fallback);
  if (method === 'success') {
    toast.success(text, { id: `ok:${text}` });
  } else if (method === 'info') {
    toast.info(text, { id: `info:${text}` });
  } else if (method === 'warning') {
    toast.warning(text, { id: `warn:${text}`, duration: 5000 });
  } else {
    toast.error(text, { id: `err:${text}`, duration: 6000 });
  }
}

export async function runWithToast(loadingMessage, fn, successMessage) {
  const id = toast.loading(loadingMessage);
  try {
    const result = await fn();
    const okText = typeof successMessage === 'function' ? successMessage(result) : successMessage;
    if (okText) toast.success(okText, { id });
    else toast.dismiss(id);
    return result;
  } catch (err) {
    toast.error(friendlyError(err, 'Action failed. Please try again.'), { id, duration: 6000 });
    throw err;
  }
}
