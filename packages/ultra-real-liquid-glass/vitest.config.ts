import { defineConfig } from 'vitest/config';

const domTests = 'src/**/*.dom.test.{ts,tsx}';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: [domTests],
        },
      },
      {
        test: {
          name: 'dom',
          environment: 'happy-dom',
          include: [domTests],
          setupFiles: ['./vitest.setup.dom.ts'],
        },
      },
    ],
  },
});
