import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { ThemeProvider } from './components/theme-provider'
import { registerServiceWorker } from './lib/sw-register'

// 手动注册 SW，启用 updateViaCache: 'none'，避免 sw.js 被 HTTP 缓存导致检测不到更新
// 开发模式下 vite 不产出 sw.js，跳过注册以免 404 报错
if (import.meta.env.PROD) registerServiceWorker()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider defaultTheme="dark" storageKey="rhythm-game-theme">
      <App />
    </ThemeProvider>
  </React.StrictMode>,
)