import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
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
            borderColor: "rgba(239, 68, 68, 0.75)",
          },
          "50%": {
            borderColor: "rgba(239, 68, 68, 0.25)",
          },
        },
      },
      animation: {
        "bot-pulse": "botPulse 1.6s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
