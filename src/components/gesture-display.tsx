import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { HAND_CONNECTIONS } from '../systems/motion-tracker';
import type { HandGesture, HandLandmark } from '../systems/motion-tracker';

// 手势展示信息
export interface GestureMeta {
  label: string;
  color: string;
  effect: string;
}

// 手势 -> 名称 / 颜色 / 对场景的影响
export const GESTURE_META: Record<HandGesture, GestureMeta> = {
  point: { label: '指点', color: '#00f3ff', effect: '锁定最近的节拍球' },
  peace: { label: '剪刀手', color: '#ff00ff', effect: '光刃旋切周围节拍' },
  four: { label: '四指张开', color: '#a970ff', effect: '四向脉冲扩散' },
  open: { label: '张开手掌', color: '#00ff9f', effect: '冲击波推开节拍球' },
  fist: { label: '握拳', color: '#ffb300', effect: '抓取并吸取附近节拍球' }
};

// 图例展示顺序
export const GESTURE_ORDER: HandGesture[] = ['point', 'peace', 'four', 'open', 'fist'];

interface HandGestureOverlayProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  landmarks: HandLandmark[] | null;
  gesture: HandGesture | null;
  confidence: number;
  isTracking: boolean;
  showLegend?: boolean;
}

/**
 * 游戏内手势显示：摄像头画面 + 手部骨架 + 当前手势 + 手势效果图例
 */
export const HandGestureOverlay: React.FC<HandGestureOverlayProps> = ({
  videoRef,
  landmarks,
  gesture,
  confidence,
  isTracking,
  showLegend = true
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 在画布上绘制手部骨架；画面按「照镜子」镜像显示，x 同步翻转才能和画面里的手对齐
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!landmarks || landmarks.length < 21) return;

    const color = gesture ? GESTURE_META[gesture].color : '#00f3ff';
    const toX = (x: number) => (1 - x) * canvas.width; // 镜像：左手显示在左侧
    const toY = (y: number) => y * canvas.height;

    // 骨架连线
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    HAND_CONNECTIONS.forEach(([start, end]) => {
      const a = landmarks[start];
      const b = landmarks[end];
      if (!a || !b) return;
      ctx.moveTo(toX(a.x), toY(a.y));
      ctx.lineTo(toX(b.x), toY(b.y));
    });
    ctx.stroke();

    // 关节点
    landmarks.forEach((landmark, index) => {
      const isFingertip = [4, 8, 12, 16, 20].includes(index);
      ctx.beginPath();
      ctx.arc(toX(landmark.x), toY(landmark.y), isFingertip ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = isFingertip ? color : '#ffffff';
      ctx.fill();
    });
  }, [landmarks, gesture]);

  const meta = gesture ? GESTURE_META[gesture] : null;

  return (
    <div className="pointer-events-none flex flex-col gap-2">
      {/* 摄像头预览 + 骨架 */}
      <div
        className="relative w-56 aspect-[4/3] overflow-hidden rounded-md border bg-cyber-black"
        style={{
          borderColor: meta?.color ?? '#1e1e2a',
          boxShadow: meta ? `0 0 12px ${meta.color}66` : 'none'
        }}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="absolute inset-0 h-full w-full object-cover"
          // 照镜子式镜像：左手出现在画面左侧，和玩家自己的左右手一致
          style={{ transform: 'scaleX(-1)' }}
        />
        <canvas
          ref={canvasRef}
          width={320}
          height={240}
          className="absolute inset-0 h-full w-full object-cover"
        />

        {/* 手势标签 */}
        <div className="absolute left-1.5 top-1.5">
          <AnimatePresence mode="wait">
            <motion.div
              key={gesture ?? 'none'}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="rounded px-2 py-0.5 text-xs font-bold"
              style={{
                color: meta ? '#0a0a0f' : '#9ca3af',
                backgroundColor: meta ? meta.color : 'rgba(18,18,24,0.85)'
              }}
            >
              {meta ? meta.label : isTracking ? '识别中…' : '等待手部'}
            </motion.div>
          </AnimatePresence>
        </div>

        {/* 关键点状态：确认手部数据是否真的进来了 */}
        <div className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-gray-200">
          {landmarks && landmarks.length >= 21 ? `${landmarks.length}/21 关键点` : '无关键点'}
        </div>

        {/* 置信度 */}
        <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center gap-1.5">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-black/60">
            <div
              className="h-full rounded-full transition-[width] duration-150"
              style={{
                width: `${Math.round(Math.min(1, Math.max(0, confidence)) * 100)}%`,
                backgroundColor: meta?.color ?? '#00f3ff'
              }}
            />
          </div>
          <span className="text-[10px] text-gray-300">{Math.round(confidence * 100)}%</span>
        </div>
      </div>

      {/* 手势图例：当前手势高亮 + 提示它会让画面里的物体怎么变 */}
      {showLegend && (
        <div className="w-56 rounded-md cyber-panel p-2">
          <div className="mb-1 text-[10px] uppercase tracking-wider text-gray-400">手势 → 场景反应</div>
          <div className="space-y-1">
            {GESTURE_ORDER.map((item) => {
              const itemMeta = GESTURE_META[item];
              const active = item === gesture;
              return (
                <div
                  key={item}
                  className={`flex items-start gap-1.5 rounded px-1 py-0.5 text-[11px] transition-colors ${
                    active ? 'bg-white/10' : 'opacity-60'
                  }`}
                >
                  <span
                    className="mt-1 inline-block h-1.5 w-1.5 flex-shrink-0 rounded-full"
                    style={{
                      backgroundColor: itemMeta.color,
                      boxShadow: active ? `0 0 6px ${itemMeta.color}` : 'none'
                    }}
                  />
                  <span className="flex-1 leading-tight">
                    <span style={{ color: active ? itemMeta.color : '#e5e7eb' }} className="font-bold">
                      {itemMeta.label}
                    </span>
                    <span className="text-gray-400"> · {itemMeta.effect}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default HandGestureOverlay;