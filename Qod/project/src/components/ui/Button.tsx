import { forwardRef } from 'react';

type Variant = 'primary' | 'secondary' | 'accent' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: React.ReactNode;
  iconRight?: React.ReactNode;
}

const variants: Record<Variant, string> = {
  primary: 'bg-green-700 text-white hover:bg-green-800 active:bg-green-900 shadow-soft hover:shadow-card',
  secondary: 'bg-beige-200/90 text-charcoal hover:bg-beige-300 active:bg-beige-400',
  accent: 'bg-terra-500 text-white hover:bg-terra-600 active:bg-terra-700 shadow-soft hover:shadow-card',
  outline: 'border border-beige-300 bg-white text-green-800 hover:border-green-600 hover:bg-green-50/70 active:bg-green-100',
  ghost: 'text-charcoal-soft hover:bg-beige-100/90 active:bg-beige-200',
  danger: 'bg-red-700 text-white hover:bg-red-800 active:bg-red-900 shadow-soft',
};

const sizes: Record<Size, string> = {
  sm: 'min-h-[44px] px-3 py-2 text-xs gap-1.5',
  md: 'min-h-[44px] px-4 py-2 text-sm gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm font-semibold gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', icon, iconRight, className = '', children, ...props }, ref) => (
    <button
      ref={ref}
      className={`inline-flex items-center justify-center rounded-xl font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {icon}
      {children}
      {iconRight}
    </button>
  )
);
Button.displayName = 'Button';
