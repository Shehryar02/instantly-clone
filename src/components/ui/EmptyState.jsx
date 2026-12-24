'use client';

export default function EmptyState({ icon: Icon, title, description, action, bare = false }) {
  return (
    <div
      className={`flex flex-col items-center justify-center px-6 py-14 text-center ${
        bare ? '' : 'of-surface-card'
      }`}
    >
      {Icon ? (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] border border-[#e2e8f0] bg-[#f8fafc] text-[#475569]">
          <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
        </div>
      ) : null}
      <h3 className="text-[17px] font-semibold text-[#0f172a]">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-md text-[14px] leading-6 text-[#475569]">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
