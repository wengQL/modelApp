import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  // 桌面端通过 appbundle:// 协议加载，资源必须走相对路径
  base: './',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 8633,
    host: true,
  },
  build: {
    chunkSizeWarningLimit: 2500,
  },
});
