/** Tailwind is compiled ahead of time into public/css/app.css (npm run build:css),
 *  so the server needs no build step and no CDN at runtime. */
module.exports = {
  content: ['./public/**/*.{html,js}'],
  theme: {
    extend: {
      colors: {
        ink: '#141518', // page background
        panel: '#1F2126', // cards
        raised: '#26282E',
        line: '#2C2F36',
        mute: '#8B8F99',
        paper: '#F3F3EE', // main text
        lime: { DEFAULT: '#D4FF3A', dark: '#B9E02A', deep: '#3D4A12' },
        amber: { DEFAULT: '#FFA24C', soft: '#3A2A17' },
        danger: { DEFAULT: '#FF5C5C', soft: '#3A1C1E' },
      },
      fontFamily: {
        display: ['Anton', 'Impact', 'Arial Narrow', 'sans-serif'],
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
};
