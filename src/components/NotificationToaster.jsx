'use client';

import { Toaster } from 'sonner';

export default function NotificationToaster() {
  return (
    <Toaster
      theme="light"
      position="top-right"
      richColors
      closeButton
      duration={4500}
      visibleToasts={3}
      gap={10}
      offset={24}
      mobileOffset={16}
      toastOptions={{
        className: 'workspace-toast',
        closeButtonAriaLabel: 'Dismiss notification',
      }}
    />
  );
}
