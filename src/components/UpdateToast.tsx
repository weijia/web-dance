import { useState, useEffect } from 'react'
import { RefreshCw } from 'lucide-react'

// 去重标志，防止 updatefound / updated 重复触发通知
let updateAvailable = false

export default function UpdateToast() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    const handleUpdate = (reg: ServiceWorkerRegistration) => {
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing
        if (!newWorker) return

        newWorker.addEventListener('statechange', () => {
          // 新 Worker 已安装且等待中，只通知一次
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            if (!updateAvailable) {
              updateAvailable = true
              console.log('[PWA] 新版本可用')
              setShow(true)
            }
          }
        })
      })
    }

    // 注册后监听更新
    navigator.serviceWorker.ready.then((reg) => {
      handleUpdate(reg)
      // 3 秒后检查更新
      setTimeout(() => reg.update().catch(console.error), 3000)
    })

    // 每 5 分钟轮询
    const interval = setInterval(() => {
      navigator.serviceWorker.ready.then((reg) => reg.update().catch(console.error))
    }, 5 * 60 * 1000)

    return () => clearInterval(interval)
  }, [])

  const handleRefresh = async () => {
    const reg = await navigator.serviceWorker.ready
    const newWorker = reg.waiting
    if (newWorker) {
      // 发送消息让新 SW 跳过等待 —— 需要自定义 SW 监听此消息
      newWorker.postMessage({ type: 'SKIP_WAITING' })
      // 新 SW 激活后刷新页面
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        window.location.reload()
      })
    }
    setShow(false)
  }

  if (!show) return null

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
      <div className="flex items-center gap-3 bg-gray-900/95 text-white px-4 py-3 rounded-xl shadow-lg border border-cyan-500/30">
        <span className="text-sm">新版本可用</span>
        <button
          onClick={handleRefresh}
          className="px-3 py-1.5 bg-cyan-500/20 hover:bg-cyan-500/40 rounded-lg text-sm transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5 inline mr-1" />
          点击刷新
        </button>
      </div>
    </div>
  )
}
