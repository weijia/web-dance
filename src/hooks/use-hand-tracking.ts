import { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';
import { motionTracker } from '../systems/motion-tracker';
import type { TrackingState, HandLandmark, HandGesture } from '../systems/motion-tracker';

// 手部追踪钩子函数
export const useHandTracking = (videoElement: HTMLVideoElement | null = null) => {
  const [handPosition, setHandPosition] = useState<THREE.Vector3 | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [confidence, setConfidence] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [gesture, setGesture] = useState<HandGesture | null>(null);
  const [landmarks, setLandmarks] = useState<HandLandmark[] | null>(null);
  const trackerInitialized = useRef(false);
  
  // 初始化手部追踪
  useEffect(() => {
    let isActive = true;
    
    const initHandTracking = async () => {
      try {
        console.log('useHandTracking: 开始初始化手部追踪');
        
        // 画面元素可能后挂载，先让视频元素接上已有的摄像头流
        if (videoElement) {
          motionTracker.attachVideo(videoElement);
        }

        // 检查是否已经初始化
        if (trackerInitialized.current) {
          console.log('useHandTracking: 追踪器已经初始化，跳过');
          return;
        }
        
        // 初始化动作追踪系统
        console.log('useHandTracking: 调用motionTracker.initialize');
        await motionTracker.initialize(videoElement || undefined);
        trackerInitialized.current = true;
        
        // 注册状态更新回调
        console.log('useHandTracking: 注册状态更新回调');
        motionTracker.onUpdate((state: TrackingState) => {
          if (!isActive) return;

          setHandPosition(state.handPosition);
          setIsTracking(state.isTracking);
          setConfidence(state.confidence);
          setError(state.error);
          setLandmarks(state.rawLandmarks);
          // 手势由追踪系统内部做稳定化处理后下发，未识别时为空
          setGesture(state.gesture);
        });
        
      } catch (err) {
        console.error('手部追踪初始化失败:', err);
        setError('无法初始化手部追踪系统');
        setIsTracking(false);
      }
    };
    
    // 只有当videoElement存在时才初始化
    if (videoElement) {
      initHandTracking();
    }
    
    // 清理函数
    return () => {
      console.log('useHandTracking: 清理资源');
      isActive = false;
      
      // 避免重复调用dispose
      if (trackerInitialized.current) {
        try {
          motionTracker.dispose();
          trackerInitialized.current = false;
        } catch (e) {
          console.error('清理手部追踪资源时出错:', e);
        }
      }
    };
  }, [videoElement]);
  
  // 暂停追踪
  const pauseTracking = () => {
    motionTracker.pause();
  };
  
  // 恢复追踪
  const resumeTracking = () => {
    motionTracker.resume();
  };
  
  // 校准追踪
  const calibrateTracking = () => {
    motionTracker.calibrate();
  };
  
  // 获取特定关键点
  const getLandmark = (index: number) => {
    return motionTracker.getLandmark(index);
  };
  
  // 计算两个关键点之间的距离
  const getLandmarkDistance = (index1: number, index2: number) => {
    return motionTracker.getLandmarkDistance(index1, index2);
  };
  
  return {
    handPosition,
    isTracking,
    confidence,
    error,
    gesture,
    landmarks,
    pauseTracking,
    resumeTracking,
    calibrateTracking,
    getLandmark,
    getLandmarkDistance
  };
};