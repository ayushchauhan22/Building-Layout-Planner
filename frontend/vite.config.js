import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  // unit tests live next to the code; the Playwright specs in e2e/ are run with `npm run e2e`
  test: {
    include: ["src/**/*.test.js"],
  },
});
