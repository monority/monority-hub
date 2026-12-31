import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: [
        'react',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'jszip',
        '@monority/ui',
        '@monority/ui/badge',
        '@monority/ui/button',
        '@monority/ui/callout',
        '@monority/ui/card',
        '@monority/ui/checkbox',
        '@monority/ui/copy-button',
        '@monority/ui/data-list',
        '@monority/ui/divider',
        '@monority/ui/dropdown-menu',
        '@monority/ui/empty-state',
        '@monority/ui/hooks',
        '@monority/ui/icon-button',
        '@monority/ui/input',
        '@monority/ui/json-viewer',
        '@monority/ui/kbd',
        '@monority/ui/logo-mark',
        '@monority/ui/metric-grid',
        '@monority/ui/modal',
        '@monority/ui/page-header',
        '@monority/ui/password-input',
        '@monority/ui/popover',
        '@monority/ui/progress',
        '@monority/ui/search-field',
        '@monority/ui/segmented-control',
        '@monority/ui/select',
        '@monority/ui/sidebar-layout',
        '@monority/ui/sparkline',
        '@monority/ui/spinner',
        '@monority/ui/stat-card',
        '@monority/ui/status-dot',
        '@monority/ui/tabs',
        '@monority/ui/textarea',
        '@monority/ui/theme-provider',
        '@monority/ui/tooltip',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
