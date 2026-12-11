import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'path'
import fs from 'fs'
import pkg from './package.json'

/**
 * 把 scripts/generate-version.js 生成的 src/version.json 原样发到 dist 根目录。
 * 页面用 fetch('version.json', { cache:'no-store' }) 与包内版本比对，
 * 不依赖 Service Worker 也能判断线上是否有新版本。
 */
function emitVersionManifest(): Plugin {
  return {
    name: 'emit-version-manifest',
    apply: 'build',
    generateBundle() {
      const src = path.resolve(process.cwd(), 'src/version.json')
      if (!fs.existsSync(src)) return
      this.emitFile({ type: 'asset', fileName: 'version.json', source: fs.readFileSync(src, 'utf8') })
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  plugins: [
    react(),
    emitVersionManifest(),
    VitePWA({
      registerType: 'prompt',           // prompt 模式，不自动更新，等待用户操作
      injectRegister: null,             // 注册交给 src/lib/sw-register.ts（带 updateViaCache: 'none'）
      strategies: 'injectManifest',     // 使用自定义 SW（支持 SKIP_WAITING）
      srcDir: 'src',
      filename: 'sw.ts',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        // version.json 必须排除在预缓存之外，否则 no-store 请求也会被 SW 挡住，永远读到旧清单
        globIgnores: ['version.json'],
      },
      manifest: {
        name: 'Web Dance',
        short_name: 'WebDance',
        description: '基于网页的 3D 节奏游戏',
        theme_color: '#0a0a0f',
        background_color: '#0a0a0f',
        display: 'standalone',
        icons: [
          {
            src: './favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), './src'),
    },
  },
  define: {
    '__APP_BUILD_TIME__': JSON.stringify(new Date().toISOString()),
    '__APP_VERSION__': JSON.stringify(pkg.version),
  },
})