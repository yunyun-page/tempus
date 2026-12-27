import { defineConfig, type Plugin } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';

function createBuildId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function emitVersionJson(buildId: string): Plugin {
  return {
    name: 'emit-version-json',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify({ buildId }),
      });
    },
  };
}

export default defineConfig(() => {
  const buildId = createBuildId();

  return {
    // Unit tests never process CSS, so skip the Tailwind plugin under Vitest.
    plugins: [process.env.VITEST ? null : tailwindcss(), emitVersionJson(buildId)],
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      // Never ship source maps (or source-level disclosures) to production.
      sourcemap: false,
    },
    test: {
      // Test files clean up global stubs in afterEach, so workers can be reused.
      isolate: false,
    },
  };
});
