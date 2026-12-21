import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/config/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          teal: {
            50: "#f2fbf9",
            100: "#dff5f0",
            200: "#b9e8dd",
            300: "#86d4c3",
            400: "#4fb8a3",
            500: "#2a9a86",
            700: "#1a6f63", // Deep Teal Primary
            800: "#165a52",
            900: "#134a44",
            950: "#0b2e2b",
          },
          amber: {
            50: "#fff9ed",
            100: "#ffefc9",
            200: "#f9dc8e",
            300: "#f2c85f",
            400: "#ebb23a",
            500: "#e09a1f", // Warm Amber Accent
            600: "#c47a12",
            700: "#9d5a10",
            800: "#7f4713",
            900: "#683b14",
            950: "#3d1f07",
          },
          grey: {
            50: "#fbfaf7",
            100: "#f5f3ee",
            200: "#e8e4dc",
            300: "#d6d1c7",
            400: "#a9a49a",
            500: "#7a766f",
            600: "#5f5c57",
            700: "#454340",
            800: "#2d2c2a",
            900: "#1c1c1a",
            950: "#121211",
          },
        },
        paper: "#fbfaf7",
        ink: "#1c1c1a",
      },
      fontFamily: {
        sans: ["var(--font-body)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 2px 8px rgba(28, 28, 26, 0.04), 0 8px 24px rgba(28, 28, 26, 0.04)",
        lift: "0 8px 24px rgba(28, 28, 26, 0.08), 0 2px 6px rgba(28, 28, 26, 0.04)",
        glow: "0 0 0 1px rgba(26, 111, 99, 0.12), 0 8px 24px rgba(26, 111, 99, 0.08)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(14px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "slide-in": {
          "0%": { opacity: "0", transform: "translateX(-10px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "slow-float": {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-6px)" },
        },
      },
      animation: {
        "fade-up": "fade-up 0.6s cubic-bezier(0.16, 1, 0.3, 1) both",
        "fade-in": "fade-in 0.5s ease-out both",
        "slide-in": "slide-in 0.5s ease-out both",
        "slow-float": "slow-float 5s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
export default config;
