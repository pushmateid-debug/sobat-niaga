import React from 'react';

export function FoxMark({ className = '' }) {
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M6 5l14 8c3-1 5-1 8 0L42 5l-2 20 4 5-20 14L4 30l4-5z" fill="#FF7A00" stroke="#0B1F44" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M7 25c7 1 12 5 17 10 5-5 10-9 17-10l-3 7-14 10-14-10z" fill="#F8FAFC" />
      <path d="M13 23l5 2m12 0 5-2" stroke="#0B1F44" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M20 32h8l-4 4z" fill="#0B1F44" />
    </svg>
  );
}

export function BrandWordmark() {
  return <span className="trengdi-wordmark"><FoxMark className="trengdi-mark" /><span>Trengdi<span className="trengdi-wordmark-dot">.</span></span></span>;
}
