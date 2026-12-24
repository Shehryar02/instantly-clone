'use client';

export default function GlobalError({ error, reset }) {
  const refId = error?.digest || 'GLOBAL-ERR';
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'Inter, system-ui, sans-serif', background: '#f8fafc', color: '#0f172a' }}>
        <main style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <div style={{ maxWidth: 460, width: '100%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 28 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Something went wrong</h1>
            <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.6, color: '#475569' }}>
              OutreachFlow hit an unexpected error. Please try again.
            </p>
            <p style={{ marginTop: 8, fontSize: 12, color: '#64748b' }}>
              Reference ID: <code>{refId}</code>
            </p>
            <button
              type="button"
              onClick={() => reset?.()}
              style={{ marginTop: 18, minHeight: 40, padding: '0 18px', borderRadius: 8, border: 'none', background: '#155eef', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
            >
              Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
