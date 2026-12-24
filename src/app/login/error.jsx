'use client';

import ErrorView from '@/components/ui/ErrorView';

export default function LoginError({ error, reset }) {
  return (
    <ErrorView
      title="Login page unavailable"
      description="Could not display the login form. Please try again."
      digest={error?.digest}
      onReset={reset}
      homeHref="/"
      homeLabel="Back to homepage"
    />
  );
}
