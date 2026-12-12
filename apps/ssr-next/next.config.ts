import path from 'node:path';
import type { NextConfig } from 'next';

// The library is linked from the pnpm workspace, which lives above this app's directory.
const workspaceRoot = path.join(import.meta.dirname, '../..');

const config: NextConfig = {
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  // The e2e suite reads the browser console itself, and /hydration-canary logs an error on
  // purpose. Echoed into the dev server's terminal, that error reads as a defect in test output.
  logging: { browserToTerminal: false },
};

export default config;
