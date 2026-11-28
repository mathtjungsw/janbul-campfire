import { defineConfig } from 'vite';

export default defineConfig({
  base: '/janbul-campfire/',
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/')) return 'three';
          if (id.includes('/node_modules/@firebase/') || id.includes('/node_modules/firebase/')) return 'google-auth';
        }
      }
    }
  }
});
