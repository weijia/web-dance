/**
 * 注册 Service Worker。
 *
 * 两个必须的细节：
 *  - `updateViaCache: 'none'`：否则 sw.js 可能被 HTTP 缓存（GitHub Pages 默认 10 分钟），
 *    浏览器一直拿旧脚本，永远检测不到更新。
 *  - React 挂载可能晚于 load 事件，先判断 readyState，避免漏注册。
 *
 * 对应 vite.config.ts 里 `injectRegister: null`，注册统一走这里。
 */
export function registerServiceWorker(swPath = 'sw.js'): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return

  const run = () => {
    let url: string
    try {
      url = new URL(swPath, document.baseURI).href
    } catch {
      url = swPath
    }

    navigator.serviceWorker
      .register(url, { updateViaCache: 'none' })
      .catch((err) => console.error('[PWA] Service Worker 注册失败:', err))
  }

  if (document.readyState === 'complete') {
    run()
  } else {
    window.addEventListener('load', run, { once: true })
  }
}