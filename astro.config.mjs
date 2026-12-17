// @ts-check
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://diff.milanjovanovic.tech',
  output: 'static',
  build: {
    // The Content-Security-Policy in public/_headers allows styles from
    // 'self' only, so every stylesheet must ship as a file in /_astro.
    inlineStylesheets: 'never'
  },
  vite: {
    build: {
      // Never inline scripts into the HTML or assets as data: URIs.
      // script-src 'self' blocks inline scripts, and real files cache better.
      assetsInlineLimit: 0
    }
  }
});
