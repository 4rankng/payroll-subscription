import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Regenerates the full PWA icon set (192/512/maskable + 180 apple-touch-icon
// + favicon.ico) from a single square source image.
// Run via: `yarn pwa:generate`
export default defineConfig({
  // favicon.png is the 512×512 square brand mark: black rounded TT tile with
  // opaque white letters. It is both the favicon source and the generator input.
  images: ['public/favicon.png'],
  preset: {
    ...minimal2023Preset,
    // iOS and Android apply their own corner mask to these tiles, so render
    // them full-bleed on the mark's own black instead of the default white
    // inset card — the tile reads as the TT mark itself.
    maskable: {
      sizes: [512],
      padding: 0,
      resizeOptions: { background: '#0F0F0F' },
    },
    apple: {
      sizes: [180],
      padding: 0,
      resizeOptions: { background: '#0F0F0F' },
    },
  },
})
