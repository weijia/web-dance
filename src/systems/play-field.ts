/**
 * 演奏区（play field）几何定义 —— 唯一真相来源
 *
 * 之前相机是 [0, 1, 2] + fov 75，目标点又只生成在 y ∈ [0.5, 2.5]，
 * 而 z = -5 处的可视范围约是 y ∈ [-8.5, 3.5]，所以所有节拍球都挤在屏幕上方一小条里。
 *
 * 这里改成：把一块以原点为中心、半高 PLAY_HALF_HEIGHT 的平面摆在 PLAY_Z 上，
 * 相机沿 -Z 正对着它，距离按 fov 反算，让这块平面刚好填满画面高度；
 * 节拍点生成、手部坐标映射、球体大小/手势作用半径全部基于同一组常量。
 */

/** 演奏区所在深度 */
export const PLAY_Z = -4;

/** 演奏区在画面上的半高（世界单位） */
export const PLAY_HALF_HEIGHT = 2.6;

/** 相机垂直视角 */
export const CAMERA_FOV = 45;

/** 相机到演奏平面的距离：让半高刚好落在画面上下边缘 */
export const CAMERA_DISTANCE = PLAY_HALF_HEIGHT / Math.tan((CAMERA_FOV / 2) * (Math.PI / 180));

/** 相机 z（演奏平面在相机前方 CAMERA_DISTANCE 处） */
export const CAMERA_Z = PLAY_Z + CAMERA_DISTANCE;

/** 屏幕宽高比，限制在 [1, 2.4]，避免超宽屏把手部可动范围拉得太离谱 */
function playAspect(): number {
  if (typeof window === 'undefined') return 16 / 9;
  const w = window.innerWidth || 16;
  const h = window.innerHeight || 9;
  return Math.min(2.4, Math.max(1, w / Math.max(1, h)));
}

/** 演奏区半宽：随画面宽高比变化，保证横向铺满 */
export function getPlayHalfWidth(): number {
  return PLAY_HALF_HEIGHT * playAspect();
}

/**
 * 归一化摄像头坐标（0~1，左上为原点）→ 演奏区世界坐标
 * 画面按「照镜子」镜像显示，所以 x 要翻转：左手在画面左侧
 * @param lx 归一化 x
 * @param ly 归一化 y
 * @param margin 边缘留白比例（0~1），避免贴边
 */
export function landmarkToPlayField(lx: number, ly: number, margin = 0.9): { x: number; y: number } {
  return {
    x: (0.5 - lx) * 2 * getPlayHalfWidth() * margin,
    y: (0.5 - ly) * 2 * PLAY_HALF_HEIGHT * margin
  };
}

/** 在演奏区内随机取一个节拍点位置，留出边距防止贴边被裁掉 */
export function randomPlayPosition(margin = 0.82): { x: number; y: number; z: number } {
  return {
    x: (Math.random() * 2 - 1) * getPlayHalfWidth() * margin,
    y: (Math.random() * 2 - 1) * PLAY_HALF_HEIGHT * margin,
    z: PLAY_Z
  };
}

/**
 * 手势作用半径的缩放系数。
 * 原来的数值（1.8 / 2.6 …）是按「可视高度约 12 单位」的旧取景调的，
 * 现在画面高度是 2 * PLAY_HALF_HEIGHT，按比例折算才能保持同样的屏幕效果。
 */
export const GESTURE_RADIUS_SCALE = (2 * PLAY_HALF_HEIGHT) / 12;