import ConfirmationProvider from '@/components/ConfirmationProvider';
import NotificationToaster from '@/components/NotificationToaster';

export const metadata = {
  title: 'Workspace',
  description: 'Manage OutreachFlow campaigns, leads, sender inboxes, and suppression lists.',
  alternates: { canonical: '/dashboard' },
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default function DashboardLayout({ children }) {
  return (
    <ConfirmationProvider>
      {children}
      <NotificationToaster />
    </ConfirmationProvider>
  );
}
