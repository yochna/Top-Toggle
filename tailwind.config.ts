import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

/**
 * Tap & Toggle design tokens. Colours are CSS variables (see globals.css) so
 * components can be themed per surface without new classes.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    container: { center: true, padding: "1rem", screens: { "2xl": "1280px" } },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        warning: { DEFAULT: "hsl(var(--warning))", foreground: "hsl(var(--warning-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        brand: {
          green: "#0E7A57",
          deep: "#0A4F39",
          forest: "#06291F",
          navy: "#101D36",
          charcoal: "#101D36",
          bg: "#FBF9F3",
          muted: "#57657A",
          mint: "#DCF3E7",
          leaf: "#7FD8AE",
          plate: "#F1EDE2",
          spark: "#F2B33D",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
        xl: "calc(var(--radius) + 4px)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-sans)", "ui-sans-serif", "sans-serif"],
      },
      keyframes: {
        "float": { "0%, 100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-6px)" } },
        "pop": { from: { opacity: "0", transform: "scale(.85)" }, to: { opacity: "1", transform: "none" } },
        "step-next": { from: { opacity: "0", transform: "translateX(16px)" }, to: { opacity: "1", transform: "none" } },
        "step-back": { from: { opacity: "0", transform: "translateX(-16px)" }, to: { opacity: "1", transform: "none" } },
        "rise": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "pulse-ring": { "0%": { transform: "scale(.8)", opacity: ".6" }, "100%": { transform: "scale(2.4)", opacity: "0" } },
      },
      animation: {
        float: "float 5s ease-in-out infinite",
        pop: "pop .5s cubic-bezier(.34,1.56,.64,1) both",
        "step-next": "step-next .4s cubic-bezier(.16,1,.3,1) both",
        "step-back": "step-back .4s cubic-bezier(.16,1,.3,1) both",
        rise: "rise .5s cubic-bezier(.2,.7,.2,1) both",
        "pulse-ring": "pulse-ring 1.8s cubic-bezier(.2,.7,.2,1) infinite",
      },
      boxShadow: {
        card: "0 1px 2px rgba(16, 29, 54, 0.05)",
        raised: "0 14px 34px -14px rgba(10, 79, 57, 0.28), 0 2px 6px rgba(16, 29, 54, 0.05)",
        lift: "0 30px 60px -28px rgba(10, 79, 57, 0.45), 0 4px 14px -6px rgba(16, 29, 54, 0.10)",
      },
    },
  },
  plugins: [animate],
};
export default config;
