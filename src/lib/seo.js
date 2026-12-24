import { getSiteUrl, SITE_DESCRIPTION, SITE_NAME } from './site.js';

export function absoluteUrl(pathname = '/') {
  const base = getSiteUrl();
  if (!pathname || pathname === '/') return `${base}/`;
  const clean = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${base}${clean}`;
}

export function buildPageMetadata({
  title,
  description,
  path,
  ogImage = '/opengraph-image',
  ogAlt = `${SITE_NAME} — Cold email outreach software`,
  type = 'website',
  publishedTime,
  modifiedTime,
}) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: cleanPath },
    openGraph: {
      type,
      url: cleanPath,
      siteName: SITE_NAME,
      title,
      description,
      locale: 'en_US',
      ...(publishedTime ? { publishedTime } : {}),
      ...(modifiedTime ? { modifiedTime } : {}),
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: ogAlt,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [ogImage],
    },
  };
}

export function organizationSchema() {
  const siteUrl = getSiteUrl();
  return {
    '@type': 'Organization',
    '@id': `${siteUrl}/#organization`,
    name: SITE_NAME,
    url: siteUrl,
    logo: `${siteUrl}/logo.png`,
  };
}

export function websiteSchema() {
  const siteUrl = getSiteUrl();
  return {
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: SITE_NAME,
    url: siteUrl,
    publisher: {
      '@id': `${siteUrl}/#organization`,
    },
  };
}

export function softwareApplicationSchema() {
  const siteUrl = getSiteUrl();
  return {
    '@type': 'SoftwareApplication',
    '@id': `${siteUrl}/#software`,
    name: SITE_NAME,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    url: siteUrl,
    description: SITE_DESCRIPTION,
    image: `${siteUrl}/opengraph-image`,
    publisher: {
      '@id': `${siteUrl}/#organization`,
    },
    featureList: [
      'Multi-step cold email sequences with same-thread follow-ups',
      'Template variables with fallbacks, spintax, and step variants',
      'SMTP/IMAP and Gmail OAuth2 inbox rotation',
      'Per-inbox daily and hourly caps, gradual daily cap ramp, and timezone sending windows',
      'Automatic reply, out-of-office, and hard/soft bounce detection',
      'Signed RFC 8058 one-click unsubscribe and global suppression list',
      'CSV and Excel lead import with email deduplication',
    ],
  };
}

export function breadcrumbSchema(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: absoluteUrl(item.href),
    })),
  };
}

export function articleSchema({ headline, description, path, image, datePublished, dateModified }) {
  const siteUrl = getSiteUrl();
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description,
    url: absoluteUrl(path),
    image: [image.startsWith('http') ? image : absoluteUrl(image)],
    datePublished,
    dateModified: dateModified || datePublished,
    author: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: siteUrl,
    },
    publisher: {
      '@type': 'Organization',
      name: SITE_NAME,
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/logo.png`,
      },
    },
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': absoluteUrl(path),
    },
  };
}
