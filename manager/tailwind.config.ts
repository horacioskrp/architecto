import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Palette sobre, alignée sur l'identité Architecto (accent indigo).
        brand: {
          DEFAULT: "#4f46e5",
          fg: "#ffffff",
          muted: "#eef2ff",
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
