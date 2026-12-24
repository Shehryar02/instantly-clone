'use client';

import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';

export default function NotificationToaster() {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  return (
    <Toaster
      theme="light"
      position={isMobile ? 'bottom-center' : 'top-right'}
      richColors
      closeButton
      duration={4500}
      visibleToasts={3}
      gap={10}
      offset={20}
      mobileOffset={16}
      toastOptions={{
        className: 'workspace-toast',
        closeButtonAriaLabel: 'Dismiss notification',
      }}
    />
  );
}
