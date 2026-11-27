import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'BLOG_')
  return {
    plugins: [react()],
    base: './',
    ...(mode === 'localpreview' ? { define: { 'import.meta.env.VITE_API_URL': JSON.stringify('') } } : {}),
    build: { rollupOptions: { input: { main: 'index.html', pet: 'pet.html' } } },
    server: {
      proxy: {
        '/api': {
          target: process.env.BLOG_BACKEND_URL || env.BLOG_BACKEND_URL || 'http://127.0.0.1:3000',
          changeOrigin: true,
          configure(proxy) {
            proxy.on('error', (error, _request, response) => {
              if (typeof response.writeHead !== 'function' || response.headersSent || response.writableEnded) return;
              const message = error.code === 'ECONNREFUSED'
                ? '本地后端未启动或代理端口配置不正确。请运行 tools/本地测试新版.cmd，或启动 backend 后检查 BLOG_BACKEND_URL，再点击重新连接。'
                : ['ETIMEDOUT', 'ESOCKETTIMEDOUT'].includes(error.code)
                  ? '开发代理连接后端超时，请检查后端运行状态和 BLOG_BACKEND_URL，再点击重新连接。'
                  : '开发代理连接后端失败，请检查后端日志和 BLOG_BACKEND_URL，再点击重新连接。';
              response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
              response.end(JSON.stringify({ error: message }));
            });
          },
        },
      },
    },
  }
})
