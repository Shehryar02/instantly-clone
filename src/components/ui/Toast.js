'use client';

import { toast } from 'sonner';
import { friendlyError } from '@/lib/api/client';

export function notify(type, message) {
  const text = friendlyError(message, type === 'ok' ? 'Done.' : 'Something went wrong.');
  if (type === 'ok') {
    toast.success(text, { id: `ok:${text}` });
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
