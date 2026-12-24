'use client';

export default function PageHeader({ title, description, primaryAction = null, secondaryActions = null }) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between min-w-0">
      <div className="min-w-0">
        <h1 className="font-[family-name:var(--font-heading)] text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-8 text-[#0f172a]">
          {title}
        </h1>
        {description ? (
          <p className="mt-1 text-[14px] leading-5 text-[#475569]">{description}</p>
        ) : null}
      </div>
      {(secondaryActions || primaryAction) ? (
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          {secondaryActions}
          {primaryAction}
        </div>
      ) : null}
    </div>
  );
}
