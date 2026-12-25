'use client';

import React, { useId } from 'react';

const CONTROL_BASE =
  'w-full min-w-0 rounded-[8px] border bg-white px-3.5 text-[#0f172a] placeholder:text-[#64748b] text-[16px] sm:text-[14px] leading-6 transition-colors focus:border-[#155eef] focus:outline-none focus:ring-3 focus:ring-[#155eef]/15 disabled:bg-[#f8fafc] disabled:text-[#64748b]';

export function Input({ error = false, className = '', ...props }) {
  return (
    <input
      aria-invalid={error ? 'true' : undefined}
      className={`${CONTROL_BASE} min-h-[44px] sm:min-h-[40px] ${
        error ? 'border-[#be123c] focus:border-[#be123c] focus:ring-[#be123c]/15' : 'border-[#cbd5e1]'
      } ${className}`}
      {...props}
    />
  );
}

export function Select({ error = false, className = '', children, ...props }) {
  return (
    <select
      aria-invalid={error ? 'true' : undefined}
      className={`${CONTROL_BASE} min-h-[44px] sm:min-h-[40px] ${
        error ? 'border-[#be123c] focus:border-[#be123c] focus:ring-[#be123c]/15' : 'border-[#cbd5e1]'
      } ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ error = false, className = '', ...props }) {
  return (
    <textarea
      aria-invalid={error ? 'true' : undefined}
      className={`${CONTROL_BASE} py-2.5 ${
        error ? 'border-[#be123c] focus:border-[#be123c] focus:ring-[#be123c]/15' : 'border-[#cbd5e1]'
      } ${className}`}
      {...props}
    />
  );
}

export function Field({
  label,
  htmlFor,
  help,
  error,
  required = false,
  className = '',
  children,
}) {
  const autoId = useId();
  const id = htmlFor || autoId;
  const helpId = !error && help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined;

  const enhancedChild = React.isValidElement(children)
    ? React.cloneElement(children, {
        ...(describedBy
          ? {
              'aria-describedby': [children.props?.['aria-describedby'], describedBy]
                .filter(Boolean)
                .join(' '),
            }
          : {}),
        ...(error && children.props?.['aria-invalid'] === undefined ? { 'aria-invalid': 'true' } : {}),
      })
    : children;

  return (
    <div className={`min-w-0 space-y-1.5 ${className}`}>
      {label ? (
        <label htmlFor={id} className="block text-[13px] font-semibold text-[#0f172a]">
          {label}
          {required ? <span className="ml-0.5 text-[#be123c]" aria-hidden="true">*</span> : null}
        </label>
      ) : null}
      {enhancedChild}
      {error ? (
        <p id={errorId} role="alert" className="text-[13px] font-medium text-[#be123c]">
          {error}
        </p>
      ) : help ? (
        <p id={helpId} className="text-[13px] text-[#475569]">
          {help}
        </p>
      ) : null}
    </div>
  );
}
