export default function RequestError({ error, onRetry }) {
  if (!error) return null;
  return <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-rose-900 bg-rose-100/30 p-3 text-xs text-rose-800">
    <span>{error}</span><button type="button" onClick={onRetry} className="shrink-0 rounded border border-rose-800 px-3 py-1">Retry</button>
  </div>;
}
