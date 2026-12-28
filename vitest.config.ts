import { defineConfig } from 'vitest/config'

// Separate from vite.config.ts so that tests run without any Supabase values.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
