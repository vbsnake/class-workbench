import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/icon-192.png', 'icons/icon-512.png', 'apple-touch-icon.png'],
      manifest: {
        name: '本地优先班级工作台',
        short_name: '班级工作台',
        description: '班主任个人使用的本地优先班级工作台',
        lang: 'zh-CN',
        start_url: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#f4f6f8',
        theme_color: '#1768e5',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ],
        shortcuts: [
          {
            name: '快捷拍照',
            short_name: '拍照',
            url: '/?quick=camera',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }]
          }
        ]
      },
      workbox: {
        navigateFallback: '/index.html',
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2}'],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.includes('supabase'),
            handler: 'NetworkOnly'
          }
        ],
        cleanupOutdatedCaches: true
      }
    })
  ],
  server: { port: 4173, strictPort: true },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@supabase')) return 'cloud-supabase';
          if (id.includes('@tabler')) return 'ui-icons';
          if (id.includes('node_modules/react') || id.includes('node_modules\\react')) return 'react-runtime';
          if (id.includes('dexie')) return 'local-database';
          if (id.includes('pinyin-pro')) return 'pinyin-search';
          return undefined;
        }
      }
    }
  }
});
