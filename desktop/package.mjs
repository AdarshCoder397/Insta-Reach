// Builds release/Insta-Reach.app and a DMG. Only the listed files go in, so personal data cannot be packaged by accident.
import { packager } from '@electron/packager'; import { execFileSync as x } from 'node:child_process'; import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const pkg = JSON.parse(readFileSync('package.json', 'utf8')); const stage = mkdtempSync(join(tmpdir(), 'insta-reach-'));
try {
  const src = join(stage, 'src'); mkdirSync(join(src, 'web'), { recursive: true }); cpSync('build', join(src, 'build'), { recursive: true }); cpSync('web/dist', join(src, 'web', 'dist'), { recursive: true });
  writeFileSync(join(src, 'package.json'), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, type: 'module', main: pkg.main }));
  const [out] = await packager({ dir: src, out: join(stage, 'out'), name: 'Insta-Reach', platform: 'darwin', arch: process.arch, electronVersion: JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version, appBundleId: 'online.jacehaus.insta-reach', appCategoryType: 'public.app-category.business', icon: 'desktop/icon.icns', asar: true, prune: false });
  const app = join(out, 'Insta-Reach.app'); x('codesign', ['--force', '--deep', '--sign', '-', app]); x('codesign', ['--verify', '--deep', '--strict', app]);
  rmSync('release', { recursive: true, force: true }); mkdirSync('release'); x('ditto', [app, 'release/Insta-Reach.app']);
  const dmg = join(stage, 'dmg'); mkdirSync(dmg); x('ditto', [app, join(dmg, 'Insta-Reach.app')]); symlinkSync('/Applications', join(dmg, 'Applications'));
  x('hdiutil', ['create', '-quiet', '-volname', 'Insta-Reach', '-srcfolder', dmg, '-format', 'UDZO', `release/Insta-Reach-${pkg.version}-${process.arch}.dmg`]);
} finally { rmSync(stage, { recursive: true, force: true }); }
