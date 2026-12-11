import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Check, CloudDownload, Loader2 } from 'lucide-react'
import { applyUpdate, checkForUpdate, forceUpdate, getLocalVersion } from '../lib/update-check'
import type { UpdateCheckResult } from '../lib/update-check'

type Phase = 'idle' | 'checking' | 'available' | 'latest' | 'unknown' | 'applying'

interface UpdateCheckButtonProps {
  /** 深色（默认）或浅色主题 */
  theme?: 'dark' | 'light'
  /** 挂载后多久做一次静默检查（毫秒），设 0 关闭 */
  autoCheckDelay?: number
}

/**
 * 手动「检查是否有新版本」按钮。
 *
 * 自动提示（UpdateToast）依赖 Service Worker 的 updatefound，SW 整体失效时毫无反应；
 * 这个按钮走版本清单 + SW 双通道，任何情况下都能给出结论：
 *   idle → checking → available | latest | unknown → applying → 重载
 */
export default function UpdateCheckButton({ theme = 'dark', autoCheckDelay = 3000 }: UpdateCheckButtonProps) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [result, setResult] = useState<UpdateCheckResult | null>(null)
  const [open, setOpen] = useState(false)

  const busy = phase === 'checking' || phase === 'applying'
  const local = getLocalVersion()
  const dark = theme === 'dark'

  const runCheck = useCallback(async (openPanel: boolean) => {
    if (openPanel) setOpen(true)
    setPhase('checking')
    const res = await checkForUpdate()
    setResult(res)
    setPhase(res.status === 'update-available' ? 'available' : res.status === 'up-to-date' ? 'latest' : 'unknown')
  }, [])

  // 挂载后静默检查一次：有新版本时按钮上出现小圆点，不主动打扰
  // 开发模式下没有 version.json，跳过自动检查
  useEffect(() => {
    if (!autoCheckDelay || !import.meta.env.PROD) return
    const timer = setTimeout(() => {
      void runCheck(false)
    }, autoCheckDelay)
    return () => clearTimeout(timer)
  }, [autoCheckDelay, runCheck])

  // latest / unknown 自动收起，避免一直挡在页面上
  useEffect(() => {
    if (!open) return
    if (phase === 'latest') {
      const timer = setTimeout(() => setOpen(false), 4000)
      return () => clearTimeout(timer)
    }
    if (phase === 'unknown') {
      const timer = setTimeout(() => setOpen(false), 8000)
      return () => clearTimeout(timer)
    }
  }, [open, phase])

  const handleClick = () => {
    if (busy) return
    if (open) {
      setOpen(false)
      return
    }
    if (phase === 'available') {
      setOpen(true)
      return
    }
    void runCheck(true)
  }

  const handleApply = async () => {
    setPhase('applying')
    await applyUpdate()
  }

  const icon = () => {
    if (busy) return <Loader2 className="h-4 w-4 animate-spin" />
    if (phase === 'latest') return <Check className="h-4 w-4" />
    if (phase === 'unknown') return <AlertTriangle className="h-4 w-4" />
    return <CloudDownload className="h-4 w-4" />
  }

  const remote = result?.remote

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleClick}
        disabled={busy}
        aria-label="检查页面版本"
        title="检查是否有新版本"
        className={[
          'relative flex h-9 w-9 items-center justify-center rounded-md border transition-colors',
          dark
            ? 'border-neon-blue/60 bg-cyber-dark/80 text-neon-blue hover:bg-neon-blue hover:text-cyber-black'
            : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100',
          busy ? 'cursor-default opacity-70' : ''
        ].join(' ')}
      >
        {icon()}
        {phase === 'available' && !open && (
          <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-neon-pink shadow-neon-pink" />
        )}
      </button>

      {open && (
        <>
          {/* 点击外部关闭 */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />

          <div
            className={[
              'absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border p-3 text-xs shadow-xl',
              dark ? 'border-neon-blue/50 bg-cyber-dark/95 text-gray-200' : 'border-gray-200 bg-white text-gray-700'
            ].join(' ')}
          >
            <div className="mb-2 flex items-start gap-2">
              <div className="mt-0.5">{icon()}</div>
              <p className="flex-1 leading-relaxed">
                {phase === 'checking' && '正在检查线上版本…'}
                {phase === 'applying' && '正在应用更新…'}
                {result && phase !== 'checking' && phase !== 'applying' && result.message}
              </p>
            </div>

            <div className={`mb-2 space-y-0.5 ${dark ? 'text-gray-400' : 'text-gray-500'}`}>
              <div>
                本机：{local.version}
                {local.buildTime ? `（${local.buildTime}）` : ''}
              </div>
              {remote && (
                <div>
                  线上：{remote.version}
                  {remote.sha ? ` · ${remote.sha}` : ''}
                </div>
              )}
            </div>

            {phase === 'available' && (
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className={`rounded-md px-3 py-1.5 ${dark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'}`}
                >
                  稍后
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  className="rounded-md bg-neon-blue px-3 py-1.5 font-bold text-cyber-black hover:opacity-90"
                >
                  立即更新
                </button>
              </div>
            )}

            {phase === 'unknown' && (
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={handleApply}
                  className={`rounded-md px-3 py-1.5 ${dark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'}`}
                >
                  强制更新
                </button>
              </div>
            )}

            {(phase === 'idle' || phase === 'latest') && (
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void runCheck(true)}
                  className={`rounded-md px-3 py-1.5 ${dark ? 'bg-white/10 hover:bg-white/20' : 'bg-gray-100 hover:bg-gray-200'}`}
                >
                  再检查一次
                </button>
                <button
                  type="button"
                  onClick={() => forceUpdate()}
                  className={`rounded-md px-3 py-1.5 ${dark ? 'text-gray-400 hover:bg-white/10' : 'text-gray-500 hover:bg-gray-100'}`}
                  title="清空缓存与 Service Worker 后重新加载"
                >
                  强制刷新
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}