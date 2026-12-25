import { build } from 'esbuild';
await build({ entryPoints: ['desktop/main.ts'], outfile: 'build/main.mjs', bundle: true, platform: 'node', format: 'esm', target: 'node24', external: ['electron'], legalComments: 'none',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" } });
