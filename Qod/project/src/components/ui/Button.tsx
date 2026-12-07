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
  primary: 'bg-green-600 text-white hover:bg-green-700 active:bg-green-800 shadow-soft',
  secondary: 'bg-beige-200 text-charcoal hover:bg-beige-300 active:bg-beige-400',
  accent: 'bg-terra-500 text-white hover:bg-terra-600 active:bg-terra-700 shadow-soft',
  outline: 'border border-green-600 text-green-700 hover:bg-green-50 active:bg-green-100',
  ghost: 'text-charcoal-soft hover:bg-beige-100 active:bg-beige-200',
  danger: 'bg-red-700 text-white hover:bg-red-800 active:bg-red-900',
};

const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2.5',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', icon, iconRight, className = '', children, ...props }, ref) => (
    <button
      ref={ref}
      className={`inline-flex items-center justify-center rounded-full font-medium transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {icon}
      {children}
      {iconRight}
    </button>
  )
);
Button.displayName = 'Button';
