'use client';

import ErrorView from '@/components/ui/ErrorView';

export default function DashboardError({ error, reset }) {
  return (
    <ErrorView
      title="Workspace failed to load"
      description="Could not render the OutreachFlow workspace. Try again or return to the login page."
      digest={error?.digest}
      onReset={reset}
      homeHref="/dashboard"
      homeLabel="Reload workspace"
    />
  );
}
