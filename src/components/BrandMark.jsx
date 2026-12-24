import Image from 'next/image';

const LOGO_ASPECT = 760 / 202;

export function BrandLogo({ height = 34, priority = false, className = '', alt = 'OutreachFlow' }) {
  const width = Math.round(height * LOGO_ASPECT);
  return (
    <Image
      src="/logo.png"
      alt={alt}
      width={width}
      height={height}
      priority={priority}
      className={`block h-auto w-auto object-contain ${className}`}
      style={{ height, width: 'auto' }}
    />
  );
}

export default function BrandMark({ size = 32, priority = false, className = '', alt = '' }) {
  return (
    <Image
      src="/icons/icon-192.png"
      alt={alt}
      width={size}
      height={size}
      priority={priority}
      aria-hidden={alt === '' ? true : undefined}
      className={`block shrink-0 object-contain ${className}`}
    />
  );
}
