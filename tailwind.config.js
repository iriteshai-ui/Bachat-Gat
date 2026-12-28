/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#f0f4f8',
          100: '#d9e2ec',
          200: '#bcccdc',
          300: '#9fb3c8',
          400: '#627d98',
          500: '#334e68',
          600: '#243b53',
          700: '#16324f',
          800: '#0f2942',
          900: '#0a1d30',
          950: '#061320',
        },
        surface: {
          DEFAULT: '#ffffff',
          muted: '#f4f6f9',
          subtle: '#eef2f6',
          border: '#dde3ea',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'Noto Sans Devanagari',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 1px 2px rgba(10, 29, 48, 0.05), 0 1px 3px rgba(10, 29, 48, 0.04)',
        elevated: '0 8px 24px rgba(10, 29, 48, 0.10)',
      },
    },
  },
  plugins: [],
};
