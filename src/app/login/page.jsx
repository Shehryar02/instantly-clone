'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import BrandMark, { BrandLogo } from '@/components/BrandMark';
import { errorText } from '@/lib/api/client';

function resolvePostLoginPath(rawNext) {
  if (!rawNext || typeof rawNext !== 'string') return '/dashboard';
  if (!rawNext.startsWith('/') || rawNext.startsWith('//') || rawNext === '/' || rawNext === '/login') {
    return '/dashboard';
  }
  return rawNext;
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function onSubmit(event) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(errorText(data, 'Sign-in failed'));
      const rawNext = new URLSearchParams(window.location.search).get('next');
      router.replace(resolvePostLoginPath(rawNext));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="of-public-shell of-grid-backdrop min-h-screen flex flex-col">
      <header className="border-b border-[#e2e8f0] bg-white/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 sm:px-6 h-16">
          <Link
            href="/"
            aria-label="OutreachFlow home"
            className="inline-flex items-center text-[#0f172a] no-underline rounded-md focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
          >
            <BrandLogo height={34} priority />
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#334155] hover:text-[#0f172a] rounded-md px-2 py-1 focus-visible:outline-2 focus-visible:outline-[#155eef] focus-visible:outline-offset-2"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to overview
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12 sm:py-16">
        <div className="w-full max-w-[420px]">
          <div className="of-card p-6 sm:p-8 shadow-[0_12px_36px_rgba(15,23,42,0.06)]">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2">
              <BrandMark size={30} priority />
            </div>

            <h1 className="mt-4 text-[24px] font-bold tracking-[-0.025em] text-[#0f172a]">
              Log in to OutreachFlow
            </h1>
            <p className="mt-1.5 text-[14px] text-[#475569]">
              Enter your workspace email and password to access campaigns, leads, and inboxes.
            </p>

            <form onSubmit={onSubmit} className="mt-6 space-y-4" aria-busy={pending} noValidate={false}>
              <div>
                <label htmlFor="email" className="block text-[13px] font-semibold text-[#0f172a]">
                  Email address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="admin@company.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={pending}
                  className="of-input mt-1.5"
                  required
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-[13px] font-semibold text-[#0f172a]">
                  Password
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={pending}
                    className="of-input !pr-11"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    disabled={pending}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-9 w-9 items-center justify-center rounded-md text-[#475569] hover:bg-[#f1f5f9] hover:text-[#0f172a] focus-visible:outline-2 focus-visible:outline-[#155eef]"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {error ? (
                <div
                  role="alert"
                  aria-live="assertive"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-[13px] font-medium text-rose-900"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              ) : null}

              <button
                type="submit"
                disabled={pending}
                className="of-btn-primary w-full mt-2"
              >
                {pending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Logging in…
                  </>
                ) : (
                  'Log in'
                )}
              </button>
            </form>
          </div>

          <p className="mt-5 text-center text-[13px] text-[#475569]">
            Private workspace — accounts are provisioned by your administrator.
          </p>
        </div>
      </main>
    </div>
  );
}
