import { defineConfig, type Plugin } from 'vite';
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

function minifyGlslTemplates(): Plugin {
  return {
    name: 'minify-glsl-templates',
    apply: 'build',
    transform(code, id) {
      if (!id.endsWith('.ts') || !code.includes('/* glsl */')) return null;
      return code.replace(/\/\*\s*glsl\s*\*\/\s*`([^`]*)`/g, (_m, body: string) => {
        const min = body
          .replace(/\/\/[^\n]*/g, '')
          .split('\n')
          .map((line) =>
            line
              .trim()
              .replace(/\s*([;,{}()=<>?:*/&|])\s*/g, '$1')
              .replace(/ ([+-]) /g, '$1')
              .replace(/ +/g, ' '),
          )
          .filter(Boolean)
          .reduce((acc, line) => {
            if (!acc) return line;
            if (line.startsWith('#') || acc.endsWith('#')) return `${acc}\n${line}`;
            return /[;{}]$/.test(acc) ? `${acc}${line}` : `${acc} ${line}`;
          }, '');
        return '`' + min + '`';
      });
    },
  };
}

export default defineConfig(() => {
  const buildId = createBuildId();

  return {
    plugins: [tailwindcss(), emitVersionJson(buildId), minifyGlslTemplates()],
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    build: {
      // Never ship source maps (or source-level disclosures) to production.
      sourcemap: false,
    },
  };
});
