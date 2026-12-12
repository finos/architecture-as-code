import { defineConfig } from "cypress";
import 'dotenv/config';

export default defineConfig({
  e2e: {
    baseUrl: process.env.VITE_BASE_URL ?? 'http://localhost:5173',
    // The app switches to its mobile layout below 1024px.
    viewportWidth: 1366,
    viewportHeight: 900,
  },
});
