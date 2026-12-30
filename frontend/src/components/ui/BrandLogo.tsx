import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

export type BrandLogoSize = 'sm' | 'md' | 'lg' | 'xl';

export interface BrandLogoProps {
  size?: BrandLogoSize;
  showText?: boolean;
  title?: string;
  subtitle?: string;
  tone?: 'light' | 'dark';
  previewOnClick?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<BrandLogoSize, string> = {
  sm: 'h-8 w-8',
  md: 'h-10 w-10',
  lg: 'h-12 w-12',
  xl: 'h-16 w-16',
};

export function BrandLogo({
  size = 'md',
  showText = false,
  title = 'RPSIT CONNECT',
  subtitle,
  tone = 'light',
  previewOnClick = true,
  className,
}: BrandLogoProps) {
  const isDarkSurface = tone === 'dark';
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    if (!previewOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPreviewOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [previewOpen]);

  return (
    <>
      <span className={cn('inline-flex items-center gap-2.5 min-w-0', className)}>
        <img
          src="/brand/rpsit-connect-logo.png"
          alt="RPSIT Connect Logo"
          title={previewOnClick ? 'Click to view full logo' : undefined}
          onClick={
            previewOnClick
              ? (e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setPreviewOpen(true);
                }
              : undefined
          }
          className={cn(
            'aspect-square shrink-0 rounded-full object-contain select-none transition-transform duration-150',
            previewOnClick && 'cursor-zoom-in hover:scale-105',
            isDarkSurface && 'bg-white p-0.5 shadow-xs',
            SIZE_CLASSES[size],
          )}
        />
        {showText && (
          <span className="flex min-w-0 flex-col leading-tight">
            <span
              className={cn(
                'truncate text-[15px] font-bold tracking-tight',
                isDarkSurface ? 'text-white' : 'text-navy dark:text-text-primary',
              )}
            >
              {title}
            </span>
            {subtitle && (
              <span
                className={cn(
                  'mt-0.5 truncate text-[11px] font-medium',
                  isDarkSurface ? 'text-sidebar-text-muted' : 'text-text-secondary',
                )}
              >
                {subtitle}
              </span>
            )}
          </span>
        )}
      </span>

      {previewOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="RPSIT Connect Logo Preview"
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
            onClick={(e) => {
              e.stopPropagation();
              setPreviewOpen(false);
            }}
          >
            <div
              className="relative flex max-w-md w-full flex-col items-center rounded-2xl border border-border bg-white p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="Close logo preview"
                onClick={() => setPreviewOpen(false)}
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-surface-subtle text-text-secondary hover:bg-surface-hover hover:text-text-primary cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>

              <img
                src="/brand/rpsit-connect-logo.jpg"
                alt="RPSIT Connect Official Logo"
                className="h-72 w-72 sm:h-80 sm:w-80 rounded-xl object-contain select-none"
              />
              <p className="mt-3 text-base font-bold tracking-tight text-[#172B78]">
                RPSIT CONNECT
              </p>
              <p className="text-xs font-medium text-[#68738A]">
                R P Sarathy Institute of Technology
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
