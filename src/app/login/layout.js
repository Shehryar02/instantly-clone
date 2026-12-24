export const metadata = {
  title: 'Log in',
  description: 'Log in to your OutreachFlow workspace to manage cold email campaigns, leads, sender inboxes, and suppression lists.',
  alternates: { canonical: '/login' },
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default function LoginLayout({ children }) {
  return children;
}
