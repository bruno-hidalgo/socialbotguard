import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      keyframes: {
        botPulse: {
          "0%, 100%": {
            borderColor: "rgba(239, 68, 68, 0.9)",
            boxShadow: "0 0 0 0 rgba(239, 68, 68, 0.35)",
          },
          "50%": {
            borderColor: "rgba(248, 113, 113, 0.35)",
            boxShadow: "0 0 18px 2px rgba(239, 68, 68, 0.25)",
          },
        },
      },
      animation: {
        "bot-pulse": "botPulse 1.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
