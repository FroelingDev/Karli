/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        background: "#faf9f6",
        surface: "#ffffff",
        subtle: "#f3f1ec",
        foreground: "#1c1b18",
        muted: "#6c6860",
        bubble: "#efeae0",
        accent: "#2c2a26",
        online: "#2e8b57",
      },
    },
  },
  plugins: [],
};
