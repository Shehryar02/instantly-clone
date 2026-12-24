import Link from 'next/link';
import SiteHeader from '@/components/SiteHeader';
import SiteFooter from '@/components/SiteFooter';

export const metadata = {
  title: 'Page Not Found',
  description: 'The requested OutreachFlow page could not be found.',
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="of-public-shell min-h-screen flex flex-col">
      <SiteHeader />
      <main id="main-content" className="flex-1 flex items-center bg-[#f8fafc] py-20">
        <div className="of-container max-w-[680px]">
          <div className="of-card p-8 sm:p-10 space-y-5">
            <p className="font-mono text-[14px] font-semibold text-[#155eef]">404</p>
            <h1 className="of-h1 !text-[34px] !leading-[40px]">Page not found</h1>
            <p className="of-body">
              The page you requested does not exist or has moved. Use the links below to return to OutreachFlow.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link href="/" className="of-btn-primary">
                Go to homepage
              </Link>
              <Link href="/features" className="of-btn-secondary">
                Explore features
              </Link>
              <Link href="/guides" className="of-btn-secondary">
                Read guides
              </Link>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
