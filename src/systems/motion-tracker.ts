import * as THREE from 'three';
import { FilesetResolver, HandLandmarker, HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { PLAY_Z, landmarkToPlayField } from './play-field';

// 手部关键点类型
export interface HandLandmark {
  x: number;
  y: number;
  z: number;
}

// 手部追踪结果类型
export interface HandTrackingResult {
  landmarks: HandLandmark[];
  handedness: 'Left' | 'Right';
  score: number;
}

// 手势类型
export type HandGesture = 'point' | 'peace' | 'open' | 'fist' | 'four';

// MediaPipe 手部关键点连接关系（21个关键点）
export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],        // 拇指
  [0, 5], [5, 6], [6, 7], [7, 8],        // 食指
  [5, 9], [9, 10], [10, 11], [11, 12],   // 中指
  [9, 13], [13, 14], [14, 15], [15, 16], // 无名指
  [13, 17], [17, 18], [18, 19], [19, 20],// 小指
  [0, 17]                                // 手掌
];

// 手势稳定化参数
const GESTURE_HOLD_MS = 200;   // 同一手势连续出现多久才确认
const GESTURE_GRACE_MS = 350;  // 手势丢失后保持多久，避免识别抖动导致闪烁

// 追踪状态类型
export interface TrackingState {
  isTracking: boolean;
  confidence: number;
  error: string | null;
  handPosition: THREE.Vector3 | null;
  rawLandmarks: HandLandmark[] | null;
  gesture: HandGesture | null;
}

// 动作追踪系统类
export class MotionTracker {
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private mediaStream: MediaStream | null = null;
  private handLandmarker: HandLandmarker | null = null;
  private isInitialized: boolean = false;
  private initPromise: Promise<void> | null = null;
  private isProcessing: boolean = false;
  private lastProcessTime: number = 0;
  private processingInterval: number = 30; // 每30ms处理一次（约33fps）
  private useSimulation: boolean = false; // 是否使用模拟数据（当MediaPipe加载失败时）
  private simulationInterval: any = null;
  private animationFrameId: number | null = null;

  // 追踪状态
  private state: TrackingState = {
    isTracking: false,
    confidence: 0,
    error: null,
    handPosition: null,
    rawLandmarks: null,
    gesture: null
  };

  // 手势稳定化状态
  private gestureCandidate: HandGesture | null = null;
  private gestureCandidateSince: number = 0;
  private gestureLostSince: number = 0;

  // 回调函数
  private onUpdateCallbacks: ((state: TrackingState) => void)[] = [];

  /**
   * 初始化追踪系统
   * @param videoElement 视频元素（可选）
   * @returns Promise<void>
   */
  async initialize(videoElement?: HTMLVideoElement): Promise<void> {
    // 已经有画面元素时先绑定，避免重复创建隐藏 video 抢走摄像头流
    if (videoElement) {
      this.attachVideo(videoElement);
    }

    // 正在初始化时复用同一个流程，避免并发申请摄像头、重复加载模型
    if (this.initPromise) {
      return this.initPromise;
    }

    if (this.isInitialized) return;

    this.initPromise = this.doInitialize(videoElement);
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  /**
   * 把已有的摄像头流绑定到一个视频元素上
   * 页面上的 video 元素可能后挂载，这里保证它拿到同一路流
   */
  attachVideo(videoElement: HTMLVideoElement): void {
    if (this.video !== videoElement) {
      this.video = videoElement;
    }

    if (this.mediaStream && videoElement.srcObject !== this.mediaStream) {
      try {
        videoElement.srcObject = this.mediaStream;
        void videoElement.play().catch(() => undefined);
      } catch (error) {
        console.error('绑定摄像头流失败:', error);
      }
    }
  }

  private async doInitialize(videoElement?: HTMLVideoElement): Promise<void> {
    if (this.isInitialized) return;

    try {
      console.log('MotionTracker.initialize: 开始初始化');

      // 创建视频元素
      if (videoElement || this.video) {
        console.log('MotionTracker.initialize: 使用提供的视频元素');
        this.video = videoElement || this.video;
      } else {
        console.log('MotionTracker.initialize: 创建新的视频元素');
        this.video = document.createElement('video');
        this.video.setAttribute('playsinline', 'true');
        this.video.style.position = 'absolute';
        this.video.style.top = '0';
        this.video.style.left = '0';
        this.video.style.width = '160px';
        this.video.style.height = '120px';
        this.video.style.transform = 'scaleX(-1)';
        this.video.style.visibility = 'hidden';
        document.body.appendChild(this.video);
      }

      // 创建画布（用于处理视频帧）
      this.canvas = document.createElement('canvas');
      this.canvas.width = 640;
      this.canvas.height = 480;
      this.ctx = this.canvas.getContext('2d');

      // 请求摄像头权限
      console.log('MotionTracker.initialize: 请求摄像头权限');
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user'
        }
      });

      // 设置视频源
      if (this.video) {
        console.log('MotionTracker.initialize: 设置视频源');
        this.video.srcObject = this.mediaStream;
        await this.video.play();
      } else {
        console.error('MotionTracker.initialize: 视频元素不存在，无法设置源');
        throw new Error('视频元素不存在');
      }

      // 初始化MediaPipe HandLandmarker
      await this.initializeMediaPipe();

      this.isInitialized = true;
      this.state.isTracking = true;

      // 启动检测循环
      this.startDetectionLoop();

    } catch (error) {
      console.error('动作追踪初始化失败:', error);
      this.state.error = '无法初始化摄像头或模型';
      this.state.isTracking = false;

      // 如果MediaPipe初始化失败，使用模拟数据
      console.warn('使用模拟手部追踪数据');
      this.useSimulation = true;
      this.initializeSimulation();

      throw error;
    }
  }

  /**
   * 初始化MediaPipe HandLandmarker (新版 tasks-vision API)
   */
  private async initializeMediaPipe(): Promise<void> {
    try {
      // 1. 初始化 FilesetResolver
      const vision = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision/wasm'
      );

      // 2. 创建 HandLandmarker 实例
      this.handLandmarker = await HandLandmarker.createFromModelPath(
        vision,
        'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'
      );

      // 3. 设置选项（视频模式）
      await this.handLandmarker.setOptions({
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5
      });

      console.log('MediaPipe HandLandmarker 初始化成功');

    } catch (error) {
      console.error('MediaPipe HandLandmarker 初始化失败:', error);
      throw error;
    }
  }

  /**
   * 启动检测循环（使用 requestAnimationFrame）
   */
  private startDetectionLoop(): void {
    const loop = async () => {
      if (!this.state.isTracking || !this.video || !this.handLandmarker) {
        this.animationFrameId = requestAnimationFrame(loop);
        return;
      }

      const now = performance.now();
      if (now - this.lastProcessTime >= this.processingInterval && !this.isProcessing) {
        this.isProcessing = true;
        this.lastProcessTime = now;

        try {
          // 新版 API: detectForVideo(videoElement, timestamp)
          const result = this.handLandmarker.detectForVideo(this.video, now);
          this.processResults(result);
        } catch (error) {
          console.error('检测失败:', error);
        }

        this.isProcessing = false;
      }

      this.animationFrameId = requestAnimationFrame(loop);
    };

    this.animationFrameId = requestAnimationFrame(loop);
  }

  /**
   * 初始化模拟数据
   */
  private initializeSimulation(): void {
    console.log('初始化手部追踪模拟数据...');

    // 模拟Worker处理
    this.simulationInterval = setInterval(() => {
      if (this.state.isTracking) {
        // 生成随机手部位置
        const x = (Math.random() - 0.5) * 2; // -1 到 1
        const y = Math.random() * 1.5;       // 0 到 1.5
        const z = -2;                        // 固定深度

        this.state.handPosition = new THREE.Vector3(x, y, z);
        this.state.confidence = 0.7 + Math.random() * 0.3; // 70%-100%的置信度

        // 生成模拟的关键点数据
        const landmarks: HandLandmark[] = [];
        for (let i = 0; i < 21; i++) {
          landmarks.push({
            x: x + (Math.random() - 0.5) * 0.2,
            y: y + (Math.random() - 0.5) * 0.2,
            z: z + (Math.random() - 0.5) * 0.2
          });
        }
        this.state.rawLandmarks = landmarks;

        // 通知更新
        this.notifyUpdate();
      }
    }, 100);
  }

  /**
   * 处理MediaPipe结果（新版 API）
   * @param result HandLandmarkerResult
   */
  private processResults(result: HandLandmarkerResult): void {
    const now = performance.now();

    // 新版 API: result.landmarks 是二维数组 [handIndex][landmarkIndex]
    if (!result.landmarks || result.landmarks.length === 0) {
      // 没有检测到手：手势按宽限期衰减
      this.updateGestureStability(null, now);
      this.state.handPosition = null;
      this.state.confidence = 0;
      this.state.rawLandmarks = null;
      this.notifyUpdate();
      return;
    }

    // 获取第一只手的关键点
    const landmarks = result.landmarks[0];

    // 新版 API: handedness 结构不同
    let handedness = 'Right';
    let score = 0.5;
    if (result.handedness && result.handedness.length > 0 && result.handedness[0].length > 0) {
      handedness = result.handedness[0][0].categoryName || 'Right';
      score = result.handedness[0][0].score || 0.5;
    }

    // 转换为我们的数据格式
    const rawLandmarks: HandLandmark[] = landmarks.map(landmark => ({
      x: landmark.x,
      y: landmark.y,
      z: landmark.z
    }));

    // 手腕位置（关键点0）映射到游戏演奏区
    // z 与节拍球同平面，避免深度不同造成的视差（否则"看着对上了其实判不中"）
    const playField = this.toPlayField(landmarks[0].x, landmarks[0].y);
    const wristPosition = new THREE.Vector3(playField.x, playField.y, PLAY_Z);

    // 手势识别 + 稳定化
    this.updateGestureStability(this.computeRawGesture(rawLandmarks), now);

    // 更新状态
    this.state.handPosition = wristPosition;
    this.state.confidence = score;
    this.state.rawLandmarks = rawLandmarks;

    // 通知更新
    this.notifyUpdate();

    // 在画布上绘制手部关键点（调试用）
    this.drawHandLandmarks(landmarks, handedness);
  }

  /**
   * 把 MediaPipe 归一化坐标映射到游戏演奏区
   * 画面按「照镜子」镜像显示（左手出现在画面左侧），
   * 映射范围取演奏区的实际半高/半宽，保证手能触达整个屏幕
   * @param x 归一化 x（0~1）
   * @param y 归一化 y（0~1）
   */
  private toPlayField(x: number, y: number): { x: number; y: number } {
    return landmarkToPlayField(x, y, 0.92);
  }

  /**
   * 手势稳定化：候选手势需连续保持一段时间才确认，短暂丢失不会立刻清空
   * @param raw 原始识别结果
   * @param now 当前时间戳
   */
  private updateGestureStability(raw: HandGesture | null, now: number): void {
    if (raw) {
      this.gestureLostSince = 0;

      if (raw !== this.gestureCandidate) {
        this.gestureCandidate = raw;
        this.gestureCandidateSince = now;
      }

      if (
        this.state.gesture !== this.gestureCandidate &&
        now - this.gestureCandidateSince >= GESTURE_HOLD_MS
      ) {
        this.state.gesture = this.gestureCandidate;
      }
      return;
    }

    this.gestureCandidate = null;
    this.gestureCandidateSince = 0;

    if (this.state.gesture) {
      if (this.gestureLostSince === 0) {
        this.gestureLostSince = now;
      }
      if (now - this.gestureLostSince >= GESTURE_GRACE_MS) {
        this.state.gesture = null;
      }
    }
  }

  /**
   * 在画布上绘制手部关键点
   * @param landmarks 关键点数据
   * @param handedness 手的类型（左/右）
   */
  private drawHandLandmarks(landmarks: any[], handedness: string): void {
    if (!this.ctx || !this.canvas) return;

    // 清除画布
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

    // 设置绘制样式
    this.ctx.fillStyle = handedness === 'Left' ? '#ff00ff' : '#00f3ff';
    this.ctx.strokeStyle = '#ffffff';
    this.ctx.lineWidth = 2;

    // 绘制关键点
    landmarks.forEach(landmark => {
      const x = landmark.x * this.canvas!.width;
      const y = landmark.y * this.canvas!.height;

      this.ctx!.beginPath();
      this.ctx!.arc(x, y, 5, 0, 2 * Math.PI);
      this.ctx!.fill();
    });

    // 绘制连接线
    this.ctx.beginPath();
    HAND_CONNECTIONS.forEach(([start, end]) => {
      const startPoint = landmarks[start];
      const endPoint = landmarks[end];

      if (startPoint && endPoint) {
        const startX = startPoint.x * this.canvas!.width;
        const startY = startPoint.y * this.canvas!.height;
        const endX = endPoint.x * this.canvas!.width;
        const endY = endPoint.y * this.canvas!.height;

        this.ctx!.moveTo(startX, startY);
        this.ctx!.lineTo(endX, endY);
      }
    });
    this.ctx.stroke();
  }

  /**
   * 通知状态更新
   */
  private notifyUpdate(): void {
    this.onUpdateCallbacks.forEach(callback => callback({ ...this.state }));
  }

  /**
   * 注册更新回调
   * @param callback 回调函数
   */
  onUpdate(callback: (state: TrackingState) => void): void {
    this.onUpdateCallbacks.push(callback);
  }

  /**
   * 获取当前状态
   * @returns TrackingState
   */
  getState(): TrackingState {
    return { ...this.state };
  }

  /**
   * 暂停追踪
   */
  pause(): void {
    this.state.isTracking = false;
  }

  /**
   * 恢复追踪
   */
  resume(): void {
    if (this.isInitialized) {
      this.state.isTracking = true;
    }
  }

  /**
   * 清理资源
   */
  dispose(): void {
    console.log('MotionTracker.dispose: 开始清理资源');
    this.state.isTracking = false;

    // 停止动画帧循环
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    // 停止媒体流
    if (this.mediaStream) {
      console.log('MotionTracker.dispose: 停止媒体流');
      try {
        this.mediaStream.getTracks().forEach(track => track.stop());
      } catch (e) {
        console.error('停止媒体流时出错:', e);
      }
      this.mediaStream = null;
    }

    // 清理 HandLandmarker
    if (this.handLandmarker) {
      console.log('MotionTracker.dispose: 清理 HandLandmarker');
      try {
        this.handLandmarker.close();
      } catch (e) {
        console.error('关闭 HandLandmarker 时出错:', e);
      }
      this.handLandmarker = null;
    }

    // 清理模拟数据
    if (this.simulationInterval) {
      console.log('MotionTracker.dispose: 清理模拟数据');
      clearInterval(this.simulationInterval);
      this.simulationInterval = null;
    }

    // 移除视频元素 - 只有当视频元素是由我们创建的才移除
    if (this.video) {
      console.log('MotionTracker.dispose: 处理视频元素');

      // 清除视频源
      try {
        if (this.video.srcObject) {
          this.video.srcObject = null;
        }
      } catch (e) {
        console.error('清除视频源时出错:', e);
      }

      // 只有当视频元素是由我们创建的才尝试移除
      if (!this.video.hasAttribute('id')) {
        try {
          // 检查视频元素是否在DOM中
          if (this.video.parentNode) {
            console.log('MotionTracker.dispose: 从父节点移除视频元素');
            this.video.parentNode.removeChild(this.video);
          } else {
            console.log('MotionTracker.dispose: 视频元素没有父节点，无需移除');
          }
        } catch (e) {
          console.error('移除视频元素时出错:', e);
        }
      } else {
        console.log('MotionTracker.dispose: 视频元素有ID属性，不移除');
      }
    }

    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.isInitialized = false;
    this.initPromise = null;
    this.onUpdateCallbacks = [];
    this.gestureCandidate = null;
    this.gestureCandidateSince = 0;
    this.gestureLostSince = 0;
    this.state.gesture = null;
    console.log('MotionTracker.dispose: 资源清理完成');
  }

  /**
   * 设置处理间隔
   * @param interval 间隔时间（毫秒）
   */
  setProcessingInterval(interval: number): void {
    this.processingInterval = Math.max(16, interval); // 最小16ms（约60fps）
  }

  /**
   * 校准追踪
   * 在实际项目中，这里可以进行手部位置的校准
   */
  calibrate(): void {
    console.log('校准手部追踪...');
    // 实际项目中可以在这里实现校准逻辑
  }

  /**
   * 获取所有手部关键点
   * @returns HandLandmark[] | null
   */
  getAllLandmarks(): HandLandmark[] | null {
    return this.state.rawLandmarks;
  }

  /**
   * 获取特定关键点
   * @param index 关键点索引（0-20）
   * @returns HandLandmark | null
   */
  getLandmark(index: number): HandLandmark | null {
    if (!this.state.rawLandmarks || index < 0 || index >= this.state.rawLandmarks.length) {
      return null;
    }
    return this.state.rawLandmarks[index];
  }

  /**
   * 计算两个关键点之间的距离
   * @param index1 第一个关键点索引
   * @param index2 第二个关键点索引
   * @returns number | null
   */
  getLandmarkDistance(index1: number, index2: number): number | null {
    const landmark1 = this.getLandmark(index1);
    const landmark2 = this.getLandmark(index2);

    if (!landmark1 || !landmark2) return null;

    const dx = landmark1.x - landmark2.x;
    const dy = landmark1.y - landmark2.y;
    const dz = landmark1.z - landmark2.z;

    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /**
   * 检测手势（返回经稳定化处理后的手势）
   * @returns HandGesture | null
   */
  detectGesture(): HandGesture | null {
    return this.state.gesture;
  }

  /**
   * 获取当前稳定手势
   */
  getGesture(): HandGesture | null {
    return this.state.gesture;
  }

  /**
   * 根据关键点计算原始手势（未做稳定化）
   * @param landmarks 21个手部关键点
   */
  private computeRawGesture(landmarks: HandLandmark[]): HandGesture | null {
    if (landmarks.length < 21) return null;

    const distance = (a: number, b: number) => {
      const dx = landmarks[a].x - landmarks[b].x;
      const dy = landmarks[a].y - landmarks[b].y;
      const dz = landmarks[a].z - landmarks[b].z;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    };

    // 指尖离手腕的距离明显大于指根(PIP)离手腕的距离，判定为该指伸展
    const isExtended = (tip: number, pip: number, ratio = 1.15) =>
      distance(tip, 0) > distance(pip, 0) * ratio;

    const isThumbExtended = isExtended(4, 3, 1.05);
    const isIndexExtended = isExtended(8, 7);
    const isMiddleExtended = isExtended(12, 11);
    const isRingExtended = isExtended(16, 15);
    const isPinkyExtended = isExtended(20, 19);

    const fourFingersFolded =
      !isIndexExtended && !isMiddleExtended && !isRingExtended && !isPinkyExtended;

    // 识别手势
    if (fourFingersFolded) {
      return 'fist'; // 握拳（拇指状态不影响判定）
    }
    if (isIndexExtended && !isMiddleExtended && !isRingExtended && !isPinkyExtended) {
      return 'point'; // 食指指点
    }
    if (isIndexExtended && isMiddleExtended && !isRingExtended && !isPinkyExtended) {
      return 'peace'; // 剪刀手
    }
    if (isIndexExtended && isMiddleExtended && isRingExtended && isPinkyExtended) {
      return isThumbExtended ? 'open' : 'four'; // 张开手掌 / 四指张开
    }

    return null; // 无法识别的手势
  }
}

// 创建单例实例
export const motionTracker = new MotionTracker();
