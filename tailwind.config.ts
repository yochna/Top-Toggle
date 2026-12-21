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
      transitionTimingFunction: { spring: "cubic-bezier(.3,1.6,.5,1)" },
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
          green: "#16A36A",
          deep: "#176B43",
          charcoal: "#202B29",
          bg: "#F7F9F7",
          muted: "#718078",
          mint: "#DDF5E9",
          lime: "#C8F169",
          plate: "#E9EDE8",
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
        display: ["var(--font-display)", "var(--font-sans)", "ui-sans-serif", "sans-serif"],
      },
      keyframes: {
        "rise": { from: { opacity: "0", transform: "translateY(8px)" }, to: { opacity: "1", transform: "none" } },
        "pulse-ring": { "0%": { transform: "scale(.8)", opacity: ".6" }, "100%": { transform: "scale(2.4)", opacity: "0" } },
      },
      animation: {
        rise: "rise .5s cubic-bezier(.2,.7,.2,1) both",
        "pulse-ring": "pulse-ring 1.8s cubic-bezier(.2,.7,.2,1) infinite",
      },
      boxShadow: {
        card: "0 1px 2px rgba(32, 43, 41, 0.04), 0 1px 1px rgba(32, 43, 41, 0.03)",
        raised: "0 4px 16px rgba(32, 43, 41, 0.06), 0 1px 3px rgba(32, 43, 41, 0.05)",
      },
    },
  },
  plugins: [animate],
};
export default config;
