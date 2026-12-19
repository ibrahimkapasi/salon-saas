import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [preact(), VitePWA({
    registerType: 'prompt',
    includeAssets: ['icon.svg', 'apple-touch-icon.png'],
    // Sign-in pages must reach the server, not the saved copy of the app.
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallbackDenylist: [/^\/api\//] },
    manifest: {
      id: '/', name: 'SalonDesk: सैलून का खाता', short_name: 'SalonDesk', description: 'सैलून का रोज़ का हिसाब और उधार, फ़ोन में', lang: 'hi', start_url: '/', scope: '/',
      display: 'standalone', orientation: 'portrait', theme_color: '#8E1B1F', background_color: '#8E1B1F', categories: ['business'],
      icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    },
  })],
});
