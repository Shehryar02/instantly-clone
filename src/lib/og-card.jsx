import fs from 'node:fs';
import path from 'node:path';
import { ImageResponse } from 'next/og';

const logoBase64 = fs.readFileSync(path.join(process.cwd(), 'public', 'logo.png')).toString('base64');
const logoSrc = `data:image/png;base64,${logoBase64}`;

export function renderOgCard({ kicker, title, subtitle, tags = [] }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#f8fafc',
          padding: '64px 72px',
          color: '#0f172a',
          fontFamily: 'sans-serif',
          border: '1px solid #e2e8f0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoSrc} alt="OutreachFlow" height={54} width={203} />
          {kicker ? (
            <div style={{ fontSize: '18px', fontWeight: 600, color: '#155eef', letterSpacing: '0.02em' }}>
              {kicker}
            </div>
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '960px' }}>
          <div
            style={{
              fontSize: '54px',
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              color: '#0f172a',
            }}
          >
            {title}
          </div>
          <div style={{ fontSize: '24px', lineHeight: 1.4, color: '#475569' }}>
            {subtitle}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            gap: '14px',
            borderTop: '1px solid #e2e8f0',
            paddingTop: '24px',
            fontSize: '18px',
            color: '#334155',
            fontWeight: 600,
          }}
        >
          {tags.map((tag) => (
            <div
              key={tag}
              style={{
                display: 'flex',
                padding: '8px 16px',
                borderRadius: '8px',
                backgroundColor: '#ffffff',
                border: '1px solid #e2e8f0',
              }}
            >
              {tag}
            </div>
          ))}
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
}
