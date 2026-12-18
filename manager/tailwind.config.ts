import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Système de couleurs repris de la console admin Keycloak (PatternFly).
        topbar: "#1b1b1b",
        sidebar: {
          DEFAULT: "#292e34",
          hover: "#3c434a",
          active: "#3c434a",
          fg: "#e6e6e6",
          muted: "#8b8d8f",
        },
        accent: "#0088ce", // liseré d'élément actif
        primary: {
          DEFAULT: "#0066cc",
          hover: "#004f9e",
          fg: "#ffffff",
        },
        teal: {
          DEFAULT: "#009596",
          hover: "#007a7a",
        },
        page: "#f5f5f5",
        card: "#ffffff",
        line: "#d2d2d2",
        ink: "#151515",
        muted: "#6a6e73",
        danger: {
          DEFAULT: "#c9190b",
          hover: "#a30000",
        },
      },
      keyframes: {
        "slide-in": {
          from: { transform: "translateX(calc(100% + 1rem))" },
          to: { transform: "translateX(0)" },
        },
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "drawer-in": {
          from: { transform: "translateX(100%)" },
          to: { transform: "translateX(0)" },
        },
      },
      animation: {
        "slide-in": "slide-in 150ms cubic-bezier(0.16,1,0.3,1)",
        "fade-in": "fade-in 120ms ease-out",
        "drawer-in": "drawer-in 200ms cubic-bezier(0.16,1,0.3,1)",
      },
    },
  },
  plugins: [],
} satisfies Config;
