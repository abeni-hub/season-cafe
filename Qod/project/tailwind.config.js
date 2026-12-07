/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Brand ramps — SEASON CAKE botanical / terracotta palette
        cream: {
          50: '#FBF9F4',
          100: '#F4F0E8',
          200: '#EDE7DA',
          300: '#E3DACA',
        },
        beige: {
          100: '#EAE3D6',
          200: '#DED5C6',
          300: '#CFC3AE',
          400: '#BCAE95',
        },
        green: {
          50: '#F0F4F0',
          100: '#DCE6DC',
          200: '#B9CCBB',
          300: '#8FAC93',
          400: '#6C8C71',
          500: '#42634D',
          600: '#37543F',
          700: '#2C4434',
          800: '#223629',
          900: '#182720',
        },
        terra: {
          50: '#FAF1EC',
          100: '#F3E0D5',
          200: '#E4C2AC',
          300: '#D29C7D',
          400: '#BC7A56',
          500: '#A65D3D',
          600: '#8C4A2F',
          700: '#713A25',
          800: '#582D1D',
          900: '#402115',
        },
        gold: {
          100: '#F5EAD3',
          200: '#E9D3A6',
          300: '#D9B874',
          400: '#C79A45',
          500: '#A87C2C',
        },
        charcoal: {
          DEFAULT: '#292B27',
          soft: '#3C3F3A',
          muted: '#6B6F67',
        },
      },
      fontFamily: {
        display: ['"Fraunces"', 'Georgia', 'serif'],
        body: ['"Inter"', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        'display-xl': ['3.5rem', { lineHeight: '1.05', letterSpacing: '-0.02em' }],
        'display-lg': ['2.75rem', { lineHeight: '1.1', letterSpacing: '-0.02em' }],
        'display-md': ['2rem', { lineHeight: '1.15', letterSpacing: '-0.01em' }],
      },
      boxShadow: {
        soft: '0 2px 12px rgba(41,43,39,0.06)',
        card: '0 4px 20px rgba(41,43,39,0.08)',
        lift: '0 12px 32px rgba(41,43,39,0.12)',
        inset: 'inset 0 2px 4px rgba(41,43,39,0.05)',
      },
      borderRadius: {
        card: '1rem',
        pill: '999px',
      },
      keyframes: {
        'fade-up': {
          '0%': { opacity: '0', transform: 'translateY(12px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-400px 0' },
          '100%': { backgroundPosition: '400px 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.5s ease-out both',
        shimmer: 'shimmer 1.4s linear infinite',
      },
    },
  },
  plugins: [],
};
