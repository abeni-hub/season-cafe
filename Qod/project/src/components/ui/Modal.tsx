import { ReactNode, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
  footer?: ReactNode;
}

const widths = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl' };

export function Modal({ open, onClose, title, subtitle, size = 'md', children, footer }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-2 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-charcoal/50 backdrop-blur-[2px]" onClick={onClose} />
      <div
        className={`relative bg-white rounded-2xl shadow-lift w-full ${widths[size]} max-h-[90dvh] flex flex-col overflow-hidden animate-fade-up`}
      >
        <div className="shrink-0 flex items-start justify-between gap-3 px-4 sm:px-6 pt-4 sm:pt-5 pb-3 sm:pb-4 border-b border-beige-200">
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-semibold text-charcoal">{title}</h2>
            {subtitle && <p className="text-sm text-charcoal-muted mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="shrink-0 min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-full text-charcoal-muted hover:bg-beige-100 hover:text-charcoal transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 px-4 sm:px-6 py-4 sm:py-5 overflow-y-auto overscroll-contain thin-scroll">{children}</div>
        {footer && (
          <div className="shrink-0 px-4 sm:px-6 py-3 sm:py-4 border-t border-beige-200 bg-white flex flex-wrap justify-end gap-2 sm:gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
