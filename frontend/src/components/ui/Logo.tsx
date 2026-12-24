import type React from 'react';

interface LogoProps {
  size?: number;
  showText?: boolean;
  compact?: boolean;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  size = 24,
  showText = true,
  compact = false,
  className = '',
}) => {
  return (
    <div className={`flex items-center gap-2 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="64" height="64" rx="12" fill="#1e1b18" />
        <rect
          x="1.5"
          y="1.5"
          width="61"
          height="61"
          rx="10.5"
          fill="none"
          stroke="#2c2824"
          strokeWidth="2"
        />
        <path
          d="M32 14 L48 27.5 V48 C48 49.1 47.1 50 46 50 H18 C16.9 50 16 49.1 16 48 V27.5 L32 14 Z"
          fill="none"
          stroke="#d9983a"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M26 50 V35.5 C26 34.4 26.9 33.5 28 33.5 H36 C37.1 33.5 38 34.4 38 35.5 V50"
          fill="none"
          stroke="#d9983a"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {showText && (
        <div className="flex flex-col leading-none gap-0.5">
          <span className="font-semibold tracking-[0.08em] text-[12.5px] text-stone-100 uppercase">
            Renovix
          </span>
          {!compact && (
            <span className="text-[10px] tracking-[0.06em] uppercase text-stone-500 font-medium">
              3D Room Planner
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default Logo;
