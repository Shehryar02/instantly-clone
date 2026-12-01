import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import ConfirmationProvider from "@/components/ConfirmationProvider";
import NotificationToaster from "@/components/NotificationToaster";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const title = "Cold Email Campaigns & Automated Follow-ups | OutreachFlow";
const description = "OutreachFlow runs cold email campaigns: add leads, send sequences, and deliver automatic follow-ups, with a record of every send, reply, bounce, and unsubscribe.";

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: title,
    template: "%s | OutreachFlow",
  },
  description,
  applicationName: "OutreachFlow",
  keywords: [
    "cold email",
    "email campaigns",
    "automated follow-ups",
    "outreach software",
    "lead sequences",
    "email deliverability",
    "OutreachFlow",
  ],
  authors: [{ name: "OutreachFlow" }],
  creator: "OutreachFlow",
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  icons: {
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/favicon.svg"],
  },
  manifest: "/site.webmanifest",
  openGraph: {
    type: "website",
    url: "/",
    siteName: "OutreachFlow",
    title,
    description,
    locale: "en_US",
    images: [
      {
        url: "/artwork/blue-ribbons.png",
        width: 1672,
        height: 941,
        alt: "OutreachFlow, cold email campaign workspace",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: ["/artwork/blue-ribbons.png"],
  },
  category: "business",
};

export const viewport = {
  themeColor: "#155eef",
  width: "device-width",
  initialScale: 1,
};

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "OutreachFlow",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: siteUrl,
  description,
  image: `${siteUrl}/icons/icon-512.png`,
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[#f9fafb] text-[#182230] font-sans">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <ConfirmationProvider>{children}<NotificationToaster /></ConfirmationProvider>
      </body>
    </html>
  );
}
