import { forwardRef, useId } from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, hint, className = '', id, ...props }, ref) => {
    const autoId = useId();
    const inputId = id ?? autoId;
    return (
      <div className={className}>
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-charcoal mb-1.5">
            {label}
          </label>
        )}
        <input
          ref={ref}
          id={inputId}
          className={`w-full h-11 min-h-[44px] px-3.5 rounded-lg border bg-white text-sm text-charcoal placeholder:text-charcoal-muted/60 transition-colors focus:outline-none focus:ring-2 focus:ring-green-500/40 focus:border-green-500 ${
            error ? 'border-red-500' : 'border-beige-300'
          }`}
          {...props}
        />
        {hint && !error && <p className="mt-1 text-xs text-charcoal-muted">{hint}</p>}
        {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      </div>
    );
  }
);
Input.displayName = 'Input';

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, className = '', id, ...props }, ref) => {
    const autoId = useId();
    const inputId = id ?? autoId;
    return (
      <div className={className}>
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-charcoal mb-1.5">
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={inputId}
          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border bg-white text-sm text-charcoal placeholder:text-charcoal-muted/60 transition-colors focus:outline-none focus:ring-2 focus:ring-green-500/40 focus:border-green-500 ${
            error ? 'border-red-500' : 'border-beige-300'
          }`}
          {...props}
        />
        {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      </div>
    );
  }
);
Textarea.displayName = 'Textarea';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, className = '', id, children, ...props }, ref) => {
    const autoId = useId();
    const inputId = id ?? autoId;
    return (
      <div className={className}>
        {label && (
          <label htmlFor={inputId} className="block text-sm font-medium text-charcoal mb-1.5">
            {label}
          </label>
        )}
        <select
          ref={ref}
          id={inputId}
          className={`w-full h-11 min-h-[44px] px-3 rounded-lg border bg-white text-sm text-charcoal transition-colors focus:outline-none focus:ring-2 focus:ring-green-500/40 focus:border-green-500 ${
            error ? 'border-red-500' : 'border-beige-300'
          }`}
          {...props}
        >
          {children}
        </select>
        {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
      </div>
    );
  }
);
Select.displayName = 'Select';
