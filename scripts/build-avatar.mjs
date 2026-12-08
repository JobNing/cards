import * as esbuild from 'esbuild';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await esbuild.build({
  stdin: {
    contents: `import { createAvatar } from '@dicebear/core';
import * as lorelei from '@dicebear/lorelei';
export function avatarSvg(seed) {
  return createAvatar(lorelei, { seed: String(seed), size: 128 }).toString();
}
`,
    resolveDir: root,
    sourcefile: 'avatar-entry.js',
  },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  outfile: path.join(root, 'src/avatar.js'),
  banner: { js: '/* Built from @dicebear/core and @dicebear/lorelei. Run npm run build:avatar to refresh. */' },
});
