import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { formatPrice, formatShortDate } from '../utils/format';

interface ChartLightboxProps {
  imageUrl: string;
  caption?: string;
  reportDate: string;
  brentPrice: number;
  wtiPrice: number;
  onClose: () => void;
}

export function ChartLightbox({
  imageUrl,
  caption,
  reportDate,
  brentPrice,
  wtiPrice,
  onClose,
}: ChartLightboxProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousActive = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = previousOverflow;
      previousActive?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/75 backdrop-blur-sm sm:items-center sm:p-6 print:hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Powiększony wykres z raportu"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-t-3xl border border-slate-200 bg-white p-4 pb-6 shadow-2xl sm:rounded-3xl sm:p-6 dark:border-slate-800 dark:bg-[#141921]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-slate-700" />
        <div className="mb-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="truncate font-display text-base font-semibold text-slate-900 dark:text-white">
              {caption || `Wykres z raportu (${formatShortDate(reportDate)})`}
            </h3>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              Brent {formatPrice(brentPrice)} · WTI {formatPrice(wtiPrice)} · {formatShortDate(reportDate)}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Zamknij podgląd wykresu"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0B0F17] dark:border-slate-800">
          {imgFailed ? (
            <div className="flex min-h-[240px] items-center justify-center px-6 text-center text-sm text-slate-300">
              Nie udało się wczytać podglądu wykresu.
            </div>
          ) : (
            <img
              src={imageUrl}
              alt={caption || `Wykres notowań Brent i WTI z dnia ${reportDate}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="max-h-[70vh] w-full object-contain"
            />
          )}
        </div>
      </div>
    </div>
  );
}
