/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#f5f7ff",
          100: "#eaefff",
          200: "#d3ddff",
          300: "#aebcff",
          400: "#8093ff",
          500: "#5b6cf9",
          600: "#4450e0",
          700: "#363fb3",
          800: "#2c3390",
          900: "#272d73",
        },
      },
      boxShadow: {
        soft: "0 10px 30px -12px rgba(60, 70, 160, 0.25)",
        "soft-lg": "0 25px 60px -15px rgba(60, 70, 160, 0.35)",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
