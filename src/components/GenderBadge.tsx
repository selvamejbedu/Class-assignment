import React from 'react';
import type { Gender } from '../types/classAssignment';

export interface GenderBadgeProps {
  gender: Gender;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'icon' | 'text';
  className?: string;
}

const CONTAINER_SIZE_CLASS: Record<NonNullable<GenderBadgeProps['size']>, string> = {
  xs: 'w-[18px] h-[18px] text-[10px]',
  sm: 'w-5 h-5 text-[10px]',
  md: 'w-[22px] h-[22px] text-[11px]',
  lg: 'w-6 h-6 text-xs',
  xl: 'w-7 h-7 text-xs',
};

const ICON_SIZE_CLASS: Record<NonNullable<GenderBadgeProps['size']>, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-4 h-4',
  xl: 'w-[18px] h-[18px]',
};

export function GenderBadge({
  gender,
  size = 'sm',
  variant = 'icon',
  className = '',
}: GenderBadgeProps) {
  const isMale = gender === '남';
  const label = isMale ? '남학생' : '여학생';
  const sizeClass = CONTAINER_SIZE_CLASS[size];
  const iconClass = ICON_SIZE_CLASS[size];

  if (variant === 'text') {
    return (
      <span
        role="img"
        title={label}
        aria-label={label}
        className={`inline-flex items-center justify-center ${sizeClass} rounded-md font-semibold leading-none shrink-0 select-none ${
          isMale
            ? 'bg-sky-500/15 ring-1 ring-sky-500/30 text-sky-700 dark:text-sky-300'
            : 'bg-rose-500/15 ring-1 ring-rose-500/30 text-rose-700 dark:text-rose-300'
        } ${className}`}
      >
        {gender}
      </span>
    );
  }

  return (
    <span
      role="img"
      title={label}
      aria-label={label}
      className={`inline-flex items-center justify-center ${sizeClass} rounded-full shrink-0 select-none ${
        isMale
          ? 'bg-sky-500/15 ring-1 ring-sky-500/30 text-sky-600 dark:text-sky-300'
          : 'bg-rose-500/15 ring-1 ring-rose-500/30 text-rose-600 dark:text-rose-300'
      } ${className}`}
    >
      {isMale ? (
        <svg
          viewBox="0 0 24 24"
          className={iconClass}
          fill="none"
          aria-hidden="true"
        >
          {/* Face circle */}
          <circle
            cx="12"
            cy="13"
            r="6.2"
            className="fill-sky-100 dark:fill-sky-900/60 stroke-sky-700 dark:stroke-sky-200"
            strokeWidth="1.6"
          />
          {/* Short sporty boy hair */}
          <path
            d="M5.9 11.8C6 7.8 8.7 5.3 12.1 5.3C15.6 5.3 18.1 7.8 18.1 11.7C16.8 10.3 15.1 9.8 13.7 9.8C12.7 9.8 12.1 10.6 11.3 10.6C10.5 10.6 9.8 9.9 8.7 9.9C7.6 9.9 6.6 10.7 5.9 11.8Z"
            className="fill-sky-600 dark:fill-sky-300"
          />
          {/* Eyes */}
          <circle cx="9.9" cy="13.5" r="0.9" className="fill-sky-900 dark:fill-sky-100" />
          <circle cx="14.1" cy="13.5" r="0.9" className="fill-sky-900 dark:fill-sky-100" />
          {/* Smile */}
          <path
            d="M10.2 16C10.8 16.7 13.2 16.7 13.8 16"
            className="stroke-sky-800 dark:stroke-sky-100"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          viewBox="0 0 24 24"
          className={iconClass}
          fill="none"
          aria-hidden="true"
        >
          {/* Side twin-tail puffs */}
          <circle cx="5.2" cy="11.2" r="2.1" className="fill-rose-500 dark:fill-rose-400" />
          <circle cx="18.8" cy="11.2" r="2.1" className="fill-rose-500 dark:fill-rose-400" />
          {/* Face circle */}
          <circle
            cx="12"
            cy="13.1"
            r="6.1"
            className="fill-rose-100 dark:fill-rose-900/60 stroke-rose-700 dark:stroke-rose-200"
            strokeWidth="1.6"
          />
          {/* Bob/bangs hair */}
          <path
            d="M5.9 12.1C6 8 8.7 5.4 12 5.4C15.3 5.4 18 8 18.1 12.1C16.8 10.9 15.2 10.1 13.5 10.1C12.7 10.1 12.4 10.9 12 10.9C11.6 10.9 11.3 10.1 10.5 10.1C8.8 10.1 7.2 10.9 5.9 12.1Z"
            className="fill-rose-500 dark:fill-rose-300"
          />
          {/* Eyes */}
          <circle cx="9.9" cy="13.7" r="0.9" className="fill-rose-900 dark:fill-rose-100" />
          <circle cx="14.1" cy="13.7" r="0.9" className="fill-rose-900 dark:fill-rose-100" />
          {/* Rosy cheeks */}
          <circle cx="8.3" cy="15.1" r="0.75" className="fill-rose-400/70 dark:fill-rose-300/60" />
          <circle cx="15.7" cy="15.1" r="0.75" className="fill-rose-400/70 dark:fill-rose-300/60" />
          {/* Smile */}
          <path
            d="M10.3 16.2C10.9 16.9 13.1 16.9 13.7 16.2"
            className="stroke-rose-800 dark:stroke-rose-100"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      )}
    </span>
  );
}
