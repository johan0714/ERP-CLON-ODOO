import React from 'react';

export default function Badge({ children, variant = 'neutral', size = 'sm', className = '' }) {
  const variantStyles = {
    success: 'bg-emerald-50/70 text-emerald-800 border-emerald-200/80',
    warning: 'bg-amber-50/70 text-amber-800 border-amber-200/80',
    danger: 'bg-rose-50/70 text-rose-700 border-rose-200/80',
    info: 'bg-slate-50 text-slate-700 border-slate-200',
    primary: 'bg-[#f0f7f9] text-[#0f5f73] border-[#c4dce2]',
    neutral: 'bg-slate-50 text-slate-600 border-slate-200',
  };

  const sizeStyles = {
    xs: 'px-1.5 py-0.5 text-[10px] font-medium',
    sm: 'px-2 py-0.5 text-[11px] font-medium',
    md: 'px-2.5 py-0.5 text-xs font-medium',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border ${variantStyles[variant] || variantStyles.neutral} ${sizeStyles[size] || sizeStyles.sm} ${className}`}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-65 shrink-0" />
      <span>{children}</span>
    </span>
  );
}
