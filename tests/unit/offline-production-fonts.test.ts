import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const scannedExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.css', '.html', '.mjs', '.cjs']);
const ignoredDirectories = new Set(['.git', '.next', 'node_modules', 'coverage', 'dist']);

function collectFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    if (ignoredDirectories.has(entry)) continue;
    const fullPath = path.join(directory, entry);
    const stats = statSync(fullPath);
    if (stats.isDirectory()) {
      files.push(...collectFiles(fullPath));
      continue;
    }
    if (scannedExtensions.has(path.extname(entry))) files.push(fullPath);
  }
  return files;
}

describe('offline production fonts', () => {
  it('does not import Google Fonts or reference the Google Fonts CDN', () => {
    const googleImport = ['next/font', 'google'].join('/');
    const googleCssHost = ['fonts', 'googleapis', 'com'].join('.');
    const googleFileHost = ['fonts', 'gstatic', 'com'].join('.');
    const offenders = collectFiles(root).filter((file) => {
      if (file.endsWith('offline-production-fonts.test.ts')) return false;
      const source = readFileSync(file, 'utf8');
      return source.includes(googleImport) || source.includes(googleCssHost) || source.includes(googleFileHost);
    });
    expect(offenders).toEqual([]);
  });

  it('bundles licensed local WOFF2 files for the production typefaces', () => {
    const fontsDir = path.join(root, 'app', 'fonts');
    const required = [
      'DMSans-latin.woff2',
      'GeistMono-latin.woff2',
      'LibreBaskerville-Regular.woff2',
      'LibreBaskerville-Bold.woff2',
      'DMSans-OFL.txt',
      'GeistMono-OFL.txt',
      'OFL.txt',
    ];
    for (const name of required) {
      const bytes = readFileSync(path.join(fontsDir, name));
      expect(bytes.byteLength).toBeGreaterThan(100);
    }
    expect(readFileSync(path.join(fontsDir, 'DMSans-latin.woff2')).subarray(0, 4).toString('ascii')).toBe('wOF2');
    expect(readFileSync(path.join(fontsDir, 'GeistMono-latin.woff2')).subarray(0, 4).toString('ascii')).toBe('wOF2');
    expect(readFileSync(path.join(fontsDir, 'LibreBaskerville-Regular.woff2')).subarray(0, 4).toString('ascii')).toBe('wOF2');
    expect(readFileSync(path.join(fontsDir, 'LibreBaskerville-Bold.woff2')).subarray(0, 4).toString('ascii')).toBe('wOF2');
    expect(readFileSync(path.join(fontsDir, 'DMSans-OFL.txt'), 'utf8')).toContain('SIL Open Font License');
    expect(readFileSync(path.join(fontsDir, 'GeistMono-OFL.txt'), 'utf8')).toContain('SIL Open Font License');
    expect(readFileSync(path.join(fontsDir, 'OFL.txt'), 'utf8')).toContain('SIL Open Font License');
  });

  it('loads the existing font variables from next/font/local', () => {
    const layout = readFileSync(path.join(root, 'app', 'layout.tsx'), 'utf8');
    expect(layout).toContain("from 'next/font/local'");
    expect(layout).toContain("variable: '--font-dm-sans'");
    expect(layout).toContain("variable: '--font-geist-mono'");
    expect(layout).toContain("variable: '--font-hub-display'");
    expect(layout).toContain("weight: '400'");
    expect(layout).toContain("weight: '500'");
    expect(layout).toContain("weight: '600'");
    expect(layout).toContain("weight: '700'");
    expect(layout).toContain("weight: '100 900'");
  });
});
