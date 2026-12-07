// Tailwind CSS v3: merge into tailwind.config.js -> theme.extend
// Also load Inter (see brand.css @import or `npm i @fontsource-variable/inter`).
module.exports = {
  theme: {
    extend: {
      colors: {
        tina: {
          DEFAULT: "#2D3FE0",
          50: "#EEF0FE", 100: "#E0E5FF", 200: "#C9D2FF", 300: "#A5B2FF", 400: "#7787F5",
          500: "#4D60EA", 600: "#2D3FE0", 700: "#2232BD", 800: "#1D2A95", 900: "#1B2675", 950: "#121849",
        },
        banlaw: "#C9D2FF",
        puti: "#F7F7F4",
        uling: "#101218",
        muted: "#5B5F6B",
        line: "#D9DAD4",
        success: { DEFAULT: "#157A42", bg: "#E7F5EC" },
        danger: { DEFAULT: "#C2292E", bg: "#FCEBEC" },
        warning: { DEFAULT: "#9A5B00", bg: "#FDF2E0" },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      fontSize: {
        display: ["56px", { lineHeight: "1.05", letterSpacing: "-0.03em", fontWeight: "600" }],
        h1: ["40px", { lineHeight: "1.1", letterSpacing: "-0.025em", fontWeight: "600" }],
        h2: ["28px", { lineHeight: "1.2", letterSpacing: "-0.02em", fontWeight: "600" }],
        h3: ["20px", { lineHeight: "1.3", letterSpacing: "-0.01em", fontWeight: "600" }],
        "body-lg": ["18px", { lineHeight: "1.55" }],
        body: ["16px", { lineHeight: "1.5" }],
        label: ["14px", { lineHeight: "1.3", fontWeight: "500" }],
        caption: ["12px", { lineHeight: "1.4", fontWeight: "500" }],
      },
    },
  },
};
