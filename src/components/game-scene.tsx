import React, { useRef, useState, useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Text, Sparkles, useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { gsap } from 'gsap';

// 导入系统
import { BeatPoint } from '../systems/rhythm-engine';
import { gameManager, JudgementResult } from '../systems/game-manager';
import { effectsManager } from '../systems/effects-manager';
import { performanceMonitor, PerformanceConfig } from '../systems/performance-monitor';
import type { HandGesture } from '../systems/motion-tracker';
import { GESTURE_META } from './gesture-display';
import { GESTURE_RADIUS_SCALE } from '../systems/play-field';

// 游戏场景属性
interface GameSceneProps {
  beatMap: BeatPoint[];
  handPosition: THREE.Vector3 | null;
  gesture: HandGesture | null;
  isPaused: boolean;
  onScoreUpdate?: (score: number, combo: number, accuracy: number) => void;
  onJudgement?: (result: JudgementResult, position: THREE.Vector3) => void;
  onPerformanceUpdate?: (fps: number, deviceTier: number) => void;
}

// 目标点组件
const TargetSphere: React.FC<{
  beat: BeatPoint;
  onHit?: () => void;
  quality: 'low' | 'medium' | 'high';
  gesture: HandGesture | null;
  handPosition: THREE.Vector3 | null;
  locked?: boolean;
}> = ({ beat, onHit, quality, gesture, handPosition, locked = false }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);
  const [hovered, setHovered] = useState(false);
  const [hit, setHit] = useState(false);

  // 目标点原始位置（不随手势变化）
  const basePosition = useMemo(
    () => new THREE.Vector3(beat.position.x, beat.position.y, beat.position.z),
    [beat.position.x, beat.position.y, beat.position.z]
  );
  
  // 根据质量设置调整细节
  const sphereSegments = quality === 'low' ? 16 : quality === 'medium' ? 24 : 32;
  const sparklesCount = quality === 'low' ? 5 : quality === 'medium' ? 10 : 15;
  
  // 计算目标点的缩放和透明度（基于时间差）
  const calculateScale = () => {
    // 获取当前游戏时间
    const gameTime = performance.now() - (window as any).gameStartTime || 0;
    
    // 目标点出现时间窗口：提前1000ms出现，持续到判定时间后500ms
    const appearTime = beat.time - 1000;
    const disappearTime = beat.time + 500;
    const totalDuration = disappearTime - appearTime;
    
    // 计算当前进度
    const progress = Math.max(0, Math.min(1, (gameTime - appearTime) / totalDuration));
    
    // 缩放曲线：从0.5到1.2，然后回到0.8
    let scale = 0.5;
    if (progress < 0.5) {
      // 前半段：从0.5到1.2
      scale = 0.5 + progress * 1.4;
    } else {
      // 后半段：从1.2到0.8
      scale = 1.2 - (progress - 0.5) * 0.8;
    }
    
    // 透明度曲线：从0到1，然后回到0
    let opacity = 0;
    if (progress < 0.2) {
      // 淡入
      opacity = progress * 5;
    } else if (progress > 0.8) {
      // 淡出
      opacity = (1 - progress) * 5;
    } else {
      // 保持完全不透明
      opacity = 1;
    }
    
    return { scale, opacity };
  };
  
  // 处理命中效果
  useEffect(() => {
    if (hit && meshRef.current) {
      // 命中动画
      gsap.to(meshRef.current.scale, {
        x: 0.1,
        y: 0.1,
        z: 0.1,
        duration: 0.3,
        onComplete: () => {
          if (onHit) onHit();
        }
      });
      
      // 透明度动画
      if (meshRef.current.material instanceof THREE.Material) {
        gsap.to(meshRef.current.material, {
          opacity: 0,
          duration: 0.3
        });
      }
    }
  }, [hit, onHit]);
  
  // 悬停效果
  useEffect(() => {
    if (meshRef.current && !hit) {
      document.body.style.cursor = hovered ? 'pointer' : 'auto';
      
      if (hovered) {
        gsap.to(meshRef.current.scale, {
          x: 1.2,
          y: 1.2,
          z: 1.2,
          duration: 0.3
        });
      } else {
        // 恢复到基于时间的缩放
        const { scale } = calculateScale();
        gsap.to(meshRef.current.scale, {
          x: scale,
          y: scale,
          z: scale,
          duration: 0.3
        });
      }
    }
  }, [hovered, hit]);
  
  // 脉动动画、时间缩放，以及手势对球体的作用
  useFrame((state) => {
    const mesh = meshRef.current;
    if (!mesh || hit) return;

    const { scale, opacity } = calculateScale();
    const elapsed = state.clock.elapsedTime;

    // 手势作用：默认回到原始位置，被手势"抓住/推开/旋切"时偏移
    const position = basePosition.clone();
    let gestureScale = 1;

    if (handPosition) {
      const distance = Math.hypot(basePosition.x - handPosition.x, basePosition.y - handPosition.y);
      const dirX = basePosition.x - handPosition.x;
      const dirY = basePosition.y - handPosition.y;
      const dirLength = Math.hypot(dirX, dirY) || 1;

      // 作用半径与位移量都按演奏区尺寸折算，否则取景变小后一个手势会波及全屏
      const R = GESTURE_RADIUS_SCALE;

      if (gesture === 'fist' && distance < 1.8 * R) {
        // 握拳：把附近球体吸向手心，并压缩体积
        const pull = 1 - distance / (1.8 * R);
        position.lerp(
          new THREE.Vector3(handPosition.x, handPosition.y, basePosition.z),
          Math.min(0.85, pull * 1.2)
        );
        gestureScale = 1 - pull * 0.35;
      } else if (gesture === 'open' && distance < 2.6 * R) {
        // 张开手掌：冲击波把球体推开并放大
        const push = 1 - distance / (2.6 * R);
        position.x += (dirX / dirLength) * push * 0.5 * R;
        position.y += (dirY / dirLength) * push * 0.5 * R;
        gestureScale = 1 + push * 0.3;
      } else if (gesture === 'peace' && distance < 2.2 * R) {
        // 剪刀手：光刃绕手部旋切，球体沿切向摆动
        const tangent = Math.atan2(dirY, dirX) + Math.PI / 2;
        const strength = (1 - distance / (2.2 * R)) * 0.35 * R * Math.sin(elapsed * 6);
        position.x += Math.cos(tangent) * strength;
        position.y += Math.sin(tangent) * strength;
        gestureScale = 1 + Math.sin(elapsed * 8) * 0.12;
      } else if (gesture === 'four' && distance < 2.8 * R) {
        // 四指张开：四向脉冲，球体被间歇性外推
        const pulse = (Math.sin(elapsed * 4) * 0.5 + 0.5) * (1 - distance / (2.8 * R));
        position.x += (dirX / dirLength) * pulse * 0.6 * R;
        position.y += (dirY / dirLength) * pulse * 0.6 * R;
        gestureScale = 1 + pulse * 0.2;
      } else if (gesture === 'point' && locked) {
        // 指点：被锁定的球体轻微放大脉动
        gestureScale = 1.1 + Math.sin(elapsed * 10) * 0.08;
      }
    }

    mesh.position.copy(position);

    const finalScale = scale * gestureScale;
    mesh.scale.set(finalScale, finalScale, finalScale);

    if (mesh.material instanceof THREE.Material) {
      mesh.material.opacity = opacity;
    }

    // 被锁定时高亮
    if (mesh.material instanceof THREE.MeshStandardMaterial) {
      mesh.material.emissiveIntensity = locked ? 2.4 : hovered ? 2 : 1;
    }

    // 脉动旋转 - 低质量模式下减少计算
    const gameTime = performance.now() - ((window as any).gameStartTime || 0);
    if (quality !== 'low' || gameTime % 2 === 0) {
      mesh.rotation.x = Math.sin(gameTime * 0.002) * 0.2;
      mesh.rotation.y = Math.sin(gameTime * 0.001) * 0.2;
    }

    // 锁定环自转
    if (ringRef.current) {
      ringRef.current.rotation.z = elapsed * 3;
    }
  });
  
  // 获取目标点颜色
  const color = beat.color || '#00f3ff';
  
  // 计算目标点的缩放和透明度（基于时间差）
  const { scale, opacity } = calculateScale();
  
  return (
    <mesh
      ref={meshRef}
      position={[beat.position.x, beat.position.y, beat.position.z]}
      onPointerOver={() => setHovered(true)}
      onPointerOut={() => setHovered(false)}
      onClick={() => !hit && setHit(true)}
      scale={[scale, scale, scale]}
    >
      <sphereGeometry args={[beat.size || 0.3, sphereSegments, sphereSegments]} />
      <meshStandardMaterial 
        color={color} 
        emissive={color}
        emissiveIntensity={hovered ? 2 : 1}
        toneMapped={false}
        transparent
        opacity={opacity}
        // 低质量模式下禁用一些高级特性
        roughness={quality === 'low' ? 0.9 : 0.5}
        metalness={quality === 'low' ? 0.1 : 0.5}
      />
      {quality !== 'low' && (
        <Sparkles 
          count={sparklesCount} 
          scale={0.5} 
          size={1.5} 
          speed={0.3} 
          color={color} 
        />
      )}
      {/* 指点手势锁定环 */}
      {locked && (
        <mesh ref={ringRef} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.42, 0.5, 32, 1, 0, Math.PI * 1.5]} />
          <meshBasicMaterial color="#00f3ff" transparent opacity={0.9} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      )}
    </mesh>
  );
};

// 手部指示器组件
const HandIndicator: React.FC<{ 
  position: THREE.Vector3,
  quality: 'low' | 'medium' | 'high',
  gesture: HandGesture | null
}> = ({ position, quality, gesture }) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const auraRef = useRef<THREE.Mesh>(null);
  const trailRef = useRef<THREE.Vector3[]>([]);
  
  // 根据质量调整轨迹长度
  const maxTrailLength = quality === 'low' ? 5 : quality === 'medium' ? 8 : 10;

  // 手势决定颜色、核心球大小与光环强度
  const gestureColor = gesture ? GESTURE_META[gesture].color : '#ff00ff';
  const coreRadius =
    gesture === 'fist' ? 0.11
    : gesture === 'open' ? 0.22
    : gesture === 'peace' ? 0.15
    : gesture === 'four' ? 0.19
    : 0.14;
  const auraScale =
    gesture === 'open' ? 2.2
    : gesture === 'four' ? 1.7
    : gesture === 'peace' ? 1.4
    : gesture === 'fist' ? 0.8
    : 1.1;

  useFrame((state) => {
    if (meshRef.current) {
      // 平滑过渡到新位置
      meshRef.current.position.lerp(position, 0.3);

      // 更新轨迹 - 低质量模式下减少更新频率
      if (!(quality === 'low' && Math.random() > 0.5)) {
        trailRef.current.unshift(meshRef.current.position.clone());
        if (trailRef.current.length > maxTrailLength) {
          trailRef.current.pop();
        }
      }
    }

    // 光环：张开类手势随呼吸脉动，握拳时收紧
    if (auraRef.current) {
      const pulse = 1 + Math.sin(state.clock.elapsedTime * (gesture === 'open' ? 4 : 2)) * 0.08;
      const current = auraRef.current.scale.x;
      const target = auraScale * pulse;
      auraRef.current.scale.setScalar(current + (target - current) * 0.2);
    }
  });
  
  return (
    <>
      {/* 手部指示器 */}
      <mesh ref={meshRef} position={position}>
        <sphereGeometry args={[coreRadius, quality === 'low' ? 8 : 16, quality === 'low' ? 8 : 16]} />
        <meshBasicMaterial color={gestureColor} transparent opacity={0.75} toneMapped={false} />
        {quality !== 'low' && (
          <Sparkles 
            count={quality === 'medium' ? 10 : 20} 
            scale={0.4} 
            size={2} 
            speed={0.3} 
            color={gestureColor} 
          />
        )}
        {/* 手势光环：让用户直接看到当前手势的状态 */}
        <mesh ref={auraRef} rotation={[Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.17, 0.21, 32]} />
          <meshBasicMaterial
            color={gestureColor}
            transparent
            opacity={gesture ? 0.75 : 0.25}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      </mesh>
      
      {/* 轨迹 - 低质量模式下减少轨迹点 */}
      {trailRef.current.map((pos, index) => (
        (quality === 'low' && index % 2 === 0) || quality !== 'low' ? (
          <mesh 
            key={`trail-${index}`} 
            position={pos}
            scale={[0.08 * (1 - index / maxTrailLength), 0.08 * (1 - index / maxTrailLength), 0.08 * (1 - index / maxTrailLength)]}
          >
            <sphereGeometry args={[1, quality === 'low' ? 4 : 8, quality === 'low' ? 4 : 8]} />
            <meshBasicMaterial 
              color={gestureColor} 
              transparent 
              opacity={0.5 * (1 - index / maxTrailLength)} 
            />
          </mesh>
        ) : null
      ))}
    </>
  );
};

// 指点手势的瞄准光束：从手部指向被锁定的节拍球
const GestureBeam: React.FC<{ from: THREE.Vector3; to: THREE.Vector3 }> = ({ from, to }) => {
  const lineObject = useMemo(() => {
    const geometry = new THREE.BufferGeometry().setFromPoints([from, to]);
    const material = new THREE.LineBasicMaterial({
      color: '#00f3ff',
      transparent: true,
      opacity: 0.8,
      toneMapped: false
    });
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    return line;
  }, []);

  useEffect(() => {
    return () => {
      lineObject.geometry.dispose();
      (lineObject.material as THREE.Material).dispose();
    };
  }, [lineObject]);

  useFrame(() => {
    lineObject.geometry.setFromPoints([from, to]);
  });

  return <primitive object={lineObject} />;
};

// 自定义文本组件 - 替代@react-three/drei的Text组件
const CustomText = React.forwardRef<THREE.Mesh, {
  position: THREE.Vector3;
  color: string;
  text: string;
  fontSize: number;
}>(({ position, color, text, fontSize }, ref) => {
  const textureRef = useRef<THREE.CanvasTexture | null>(null);
  
  useEffect(() => {
    // 创建离屏画布
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    // 清除画布
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // 设置文本样式
    ctx.fillStyle = color;
    ctx.font = `bold ${canvas.height * 0.7}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    // 绘制文本
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    
    // 创建纹理
    if (textureRef.current) {
      textureRef.current.dispose();
    }
    textureRef.current = new THREE.CanvasTexture(canvas);
    
    // 清理
    return () => {
      if (textureRef.current) {
        textureRef.current.dispose();
      }
    };
  }, [text, color]);
  
  return (
    textureRef.current && (
      <mesh ref={ref} position={position}>
        <planeGeometry args={[fontSize * 5, fontSize, 1]} />
        <meshBasicMaterial
          map={textureRef.current}
          transparent={true}
          side={THREE.DoubleSide}
        />
      </mesh>
    )
  );
});

CustomText.displayName = 'CustomText';

// 判定效果组件
const JudgementEffect: React.FC<{
  result: JudgementResult;
  position: THREE.Vector3;
  onComplete: () => void;
  quality: 'low' | 'medium' | 'high';
}> = ({ result, position, onComplete, quality }) => {
  const textRef = useRef<any>(null);
  
  useEffect(() => {
    if (textRef.current) {
      // 初始状态
      textRef.current.scale.set(0.5, 0.5, 0.5);
      textRef.current.material.opacity = 1;
      
      // 动画 - 低质量模式下简化动画
      const duration = quality === 'low' ? 0.3 : 0.5;
      
      gsap.to(textRef.current.scale, {
        x: quality === 'low' ? 1.5 : 2,
        y: quality === 'low' ? 1.5 : 2,
        z: quality === 'low' ? 1.5 : 2,
        duration,
        ease: 'back.out'
      });
      
      gsap.to(textRef.current.material, {
        opacity: 0,
        duration: quality === 'low' ? 0.5 : 0.8,
        delay: quality === 'low' ? 0.1 : 0.2,
        onComplete
      });
      
      // 上升动画
      gsap.to(textRef.current.position, {
        y: position.y + (quality === 'low' ? 0.5 : 1),
        duration: quality === 'low' ? 0.7 : 1,
        ease: 'power1.out'
      });
    }
  }, []);
  
  // 根据判定结果设置颜色和文本
  let color = '#ffffff';
  let text = '';
  
  switch (result) {
    case 'perfect':
      color = '#00ff9f';
      text = '完美!';
      break;
    case 'good':
      color = '#00f3ff';
      text = '不错!';
      break;
    case 'miss':
      color = '#ff0055';
      text = '错过!';
      break;
    default:
      return null;
  }
  
  return (
    <CustomText
      ref={textRef}
      position={position}
      color={color}
      text={text}
      fontSize={0.2}
    />
  );
};

// 背景网格组件
const BackgroundGrid: React.FC<{
  quality: 'low' | 'medium' | 'high'
}> = ({ quality }) => {
  const { scene } = useThree();
  const materialRef = useRef<THREE.ShaderMaterial | null>(null);
  
  // 根据质量调整网格大小
  const gridSize = quality === 'low' ? 10 : quality === 'medium' ? 15 : 20;
  
  useEffect(() => {
    // 创建网格材质
    const material = new THREE.ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        color1: { value: new THREE.Color('#000000') },
        color2: { value: new THREE.Color('#00f3ff') }
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float time;
        uniform vec3 color1;
        uniform vec3 color2;
        varying vec2 vUv;
        
        float grid(vec2 uv, float size) {
          vec2 grid = fract(uv * size);
          return (step(0.95, grid.x) + step(0.95, grid.y)) * 0.5;
        }
        
        void main() {
          // 基础网格
          float baseGrid = grid(vUv, ${gridSize.toFixed(1)});
          
          // 动态波纹 - 低质量模式下简化计算
          float dist = length(vUv - 0.5);
          float wave = sin(dist * ${quality === 'low' ? '5.0' : '10.0'} - time * 0.5) * 0.5 + 0.5;
          
          // 混合颜色
          vec3 color = mix(color1, color2, baseGrid * wave * 0.8);
          
          // 边缘发光
          float edge = max(
            smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x),
            smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y)
          );
          
          color = mix(color, color2, edge * 0.5);
          
          gl_FragColor = vec4(color, baseGrid * 0.4 + edge * 0.2);
        }
      `,
      transparent: true,
      side: THREE.DoubleSide
    });
    
    materialRef.current = material;
    
    // 动画更新 - 低质量模式下降低更新频率
    const updateInterval = quality === 'low' ? 5 : quality === 'medium' ? 2 : 1;
    let frameCount = 0;
    
    const animate = () => {
      frameCount++;
      if (frameCount % updateInterval === 0 && material.uniforms.time) {
        material.uniforms.time.value += 0.01 * updateInterval;
      }
      requestAnimationFrame(animate);
    };
    
    animate();
    
    return () => {
      if (material) {
        material.dispose();
      }
    };
  }, [quality, gridSize]);
  
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1, 0]} receiveShadow>
      <planeGeometry args={[100, 100, quality === 'low' ? 16 : 32, quality === 'low' ? 16 : 32]} />
      <shaderMaterial
        ref={materialRef}
        uniforms={{
          time: { value: 0 },
          color1: { value: new THREE.Color('#000000') },
          color2: { value: new THREE.Color('#00f3ff') }
        }}
        vertexShader={`
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `}
        fragmentShader={`
          uniform float time;
          uniform vec3 color1;
          uniform vec3 color2;
          varying vec2 vUv;
          
          float grid(vec2 uv, float size) {
            vec2 grid = fract(uv * size);
            return (step(0.95, grid.x) + step(0.95, grid.y)) * 0.5;
          }
          
          void main() {
            // 基础网格
            float baseGrid = grid(vUv, ${gridSize.toFixed(1)});
            
            // 动态波纹
            float dist = length(vUv - 0.5);
            float wave = sin(dist * ${quality === 'low' ? '5.0' : '10.0'} - time * 0.5) * 0.5 + 0.5;
            
            // 混合颜色
            vec3 color = mix(color1, color2, baseGrid * wave * 0.8);
            
            // 边缘发光
            float edge = max(
              smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x),
              smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y)
            );
            
            color = mix(color, color2, edge * 0.5);
            
            gl_FragColor = vec4(color, baseGrid * 0.4 + edge * 0.2);
          }
        `}
        transparent={true}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
};

// 性能监控组件
const PerformanceMonitorUI: React.FC<{
  visible: boolean;
}> = ({ visible }) => {
  const [fps, setFps] = useState(60);
  const [deviceTier, setDeviceTier] = useState(2);
  const [memoryUsage, setMemoryUsage] = useState(0);
  
  useEffect(() => {
    if (!visible) return;
    
    // 订阅性能更新
    const handlePerformanceUpdate = (data: any) => {
      setFps(data.fps);
      setDeviceTier(data.deviceTier);
      setMemoryUsage(data.memoryUsage);
    };
    
    performanceMonitor.onUpdate(handlePerformanceUpdate);
    
    return () => {
      // 清理订阅
    };
  }, [visible]);
  
  if (!visible) return null;
  
  return (
    <group position={[-2, 2, -5]}>
      <CustomText
        ref={React.createRef()}
        position={[0, 0, 0]}
        color={fps >= 55 ? '#00ff00' : fps >= 30 ? '#ffff00' : '#ff0000'}
        text={`FPS: ${fps}`}
        fontSize={0.15}
      />
      <CustomText
        ref={React.createRef()}
        position={[0, -0.2, 0]}
        color="#ffffff"
        text={`设备等级: ${deviceTier === 3 ? '高' : deviceTier === 2 ? '中' : '低'}`}
        fontSize={0.15}
      />
      {memoryUsage > 0 && (
        <CustomText
          ref={React.createRef()}
          position={[0, -0.4, 0]}
          color="#ffffff"
          text={`内存: ${memoryUsage.toFixed(1)} MB`}
          fontSize={0.15}
        />
      )}
    </group>
  );
};

// 游戏场景组件
export const GameScene: React.FC<GameSceneProps> = ({ 
  beatMap, 
  handPosition,
  gesture,
  isPaused,
  onScoreUpdate,
  onJudgement,
  onPerformanceUpdate
}) => {
  const { scene, gl } = useThree();
  const [gameTime, setGameTime] = useState(0);
  const [judgementEffects, setJudgementEffects] = useState<{
    id: string;
    result: JudgementResult;
    position: THREE.Vector3;
  }[]>([]);
  const [renderQuality, setRenderQuality] = useState<'low' | 'medium' | 'high'>('medium');
  const [showPerformanceMonitor, setShowPerformanceMonitor] = useState(false);
  const lastTimeRef = useRef(0);
  const renderStartTimeRef = useRef(0);
  
  // 初始化性能监控
  useEffect(() => {
    // 初始化性能监控
    performanceMonitor.initialize();
    
    // 设置渲染时间测量回调
    performanceMonitor.setRenderTimeCallback(() => {
      const renderTime = performance.now() - renderStartTimeRef.current;
      return renderTime;
    });
    
    // 订阅性能配置更改
    performanceMonitor.onConfigChange((config) => {
      // 根据配置调整渲染质量
      if (config.particleMultiplier <= 0.5 || config.maxVisibleBeats <= 15) {
        setRenderQuality('low');
      } else if (config.particleMultiplier >= 0.9 && config.maxVisibleBeats >= 25) {
        setRenderQuality('high');
      } else {
        setRenderQuality('medium');
      }
      
      // 调整渲染器设置
      gl.setPixelRatio(config.antialiasing ? window.devicePixelRatio : 1);
      gl.shadowMap.enabled = config.shadowQuality !== 'off';
      
      switch (config.shadowQuality) {
        case 'high':
          gl.shadowMap.type = THREE.PCFSoftShadowMap;
          break;
        case 'medium':
          gl.shadowMap.type = THREE.PCFShadowMap;
          break;
        case 'low':
          gl.shadowMap.type = THREE.BasicShadowMap;
          break;
      }
    });
    
    // 订阅性能数据更新
    performanceMonitor.onUpdate((data) => {
      if (onPerformanceUpdate) {
        onPerformanceUpdate(data.fps, data.deviceTier);
      }
      
      // 根据帧率自动显示/隐藏性能监视器
      if (data.fps < 40 && !showPerformanceMonitor) {
        setShowPerformanceMonitor(true);
      } else if (data.fps > 55 && showPerformanceMonitor) {
        setShowPerformanceMonitor(false);
      }
    });
    
    // 开始监控
    performanceMonitor.start();
    
    return () => {
      // 停止监控
      performanceMonitor.stop();
    };
  }, [gl]);
  
  // 初始化游戏管理器
  useEffect(() => {
    // 初始化游戏管理器
    gameManager.initialize(scene, {
      difficulty: 'normal',
      visualEffects: renderQuality,
      judgementVisibility: true
    }, {
      onScoreUpdate: (stats) => {
        if (onScoreUpdate) {
          onScoreUpdate(stats.score, stats.combo, stats.accuracy);
        }
      },
      onJudgement: (result, position) => {
        if (result) {
          // 添加判定效果
          setJudgementEffects(prev => [
            ...prev,
            {
              id: `judgement-${Date.now()}-${Math.random()}`,
              result,
              position
            }
          ]);
          
          // 调用回调
          if (onJudgement) {
            onJudgement(result, position);
          }
        }
      }
    });
    
    // 初始化特效管理器
    effectsManager.initialize(scene);
    
    return () => {
      // 清理资源
      gameManager.dispose();
      effectsManager.dispose();
    };
  }, [scene]);
  
  // 加载谱面
  useEffect(() => {
    // 加载谱面
    if (beatMap.length > 0) {
      gameManager.loadBeatMap({
        songId: 'current-song',
        bpm: 120,
        offset: 0,
        beats: beatMap,
        difficulty: 'normal'
      });
    }
  }, [beatMap]);
  
  // 游戏时间更新
  useFrame((state) => {
    // 记录渲染开始时间
    renderStartTimeRef.current = performance.now();
    
    if (isPaused) return;
    
    // 使用游戏管理器的游戏时间
    const gameTime = gameManager.getGameTime();
    
    // 直接更新游戏时间状态
    setGameTime(gameTime);
    
    // 更新游戏管理器
    gameManager.update();
  });
  
  // 暂停/恢复游戏
  useEffect(() => {
    if (isPaused) {
      gameManager.pauseGame();
    } else {
      if (gameManager.getState() === 'paused') {
        gameManager.resumeGame();
      }
    }
  }, [isPaused]);
  
  // 检测手部与目标的碰撞
  useEffect(() => {
    // 手部位置更新时，更新到动作追踪系统
    // 实际项目中，这部分会由动作追踪系统自己处理
    if (handPosition && !isPaused) {
      // 这里只是模拟，实际项目中不需要这样做
    }
  }, [handPosition, isPaused]);
  
  // 移除过期的判定效果
  const removeJudgementEffect = (id: string) => {
    setJudgementEffects(prev => prev.filter(effect => effect.id !== id));
  };
  
  // 当前活跃节拍点，以及"指点"手势锁定的目标
  const activeBeats = gameManager.getActiveBeats();
  const lockBeat =
    gesture === 'point' && handPosition && activeBeats.length > 0
      ? activeBeats.reduce(
          (best, beat) => {
            const distance = Math.hypot(
              beat.position.x - handPosition.x,
              beat.position.y - handPosition.y
            );
            return distance < best.distance ? { beat, distance } : best;
          },
          { beat: activeBeats[0], distance: Number.POSITIVE_INFINITY }
        )
      : null;

  const lockPosition = lockBeat
    ? new THREE.Vector3(
        lockBeat.beat.position.x,
        lockBeat.beat.position.y,
        lockBeat.beat.position.z
      )
    : null;

  // 根据渲染质量调整灯光
  const renderLights = () => {
    switch (renderQuality) {
      case 'low':
        return (
          <>
            <ambientLight intensity={0.5} />
            <directionalLight position={[5, 5, 5]} intensity={0.8} />
          </>
        );
      case 'medium':
        return (
          <>
            <ambientLight intensity={0.4} />
            <directionalLight position={[5, 5, 5]} intensity={0.8} castShadow />
            <pointLight position={[0, 2, 0]} intensity={0.3} color="#ff00ff" />
          </>
        );
      case 'high':
        return (
          <>
            <ambientLight intensity={0.3} />
            <directionalLight 
              position={[5, 5, 5]} 
              intensity={0.8} 
              castShadow 
              shadow-mapSize-width={1024}
              shadow-mapSize-height={1024}
            />
            <pointLight position={[0, 2, 0]} intensity={0.5} color="#ff00ff" castShadow />
            <pointLight position={[-3, 1, -2]} intensity={0.3} color="#00f3ff" />
          </>
        );
    }
  };
  
  return (
    <>
      {/* 环境 */}
      <fog attach="fog" args={['#000', 5, renderQuality === 'low' ? 10 : 15]} />
      {renderLights()}
      
      {/* 背景 */}
      <BackgroundGrid quality={renderQuality} />
      
      {/* 活跃目标点 */}
      {activeBeats.map((beat, index) => (
        <TargetSphere 
          key={`target-${beat.time}-${index}`}
          beat={beat}
          quality={renderQuality}
          gesture={gesture}
          handPosition={handPosition}
          locked={lockBeat?.beat.time === beat.time}
          onHit={() => {
            // 实际的命中处理由游戏管理器负责
          }}
        />
      ))}
      
      {/* 手部指示器 */}
      {handPosition && (
        <HandIndicator position={handPosition} quality={renderQuality} gesture={gesture} />
      )}

      {/* 指点的瞄准光束 */}
      {handPosition && lockPosition && (
        <GestureBeam from={handPosition} to={lockPosition} />
      )}
      
      {/* 判定效果 */}
      {judgementEffects.map(effect => (
        <JudgementEffect
          key={effect.id}
          result={effect.result}
          position={effect.position}
          quality={renderQuality}
          onComplete={() => removeJudgementEffect(effect.id)}
        />
      ))}
      
      {/* 游戏暂停提示 */}
      {isPaused && (
        <CustomText
          ref={React.createRef()}
          position={[0, 0, -2]}
          color="#ff00ff"
          text="已暂停"
          fontSize={0.5}
        />
      )}
      
      {/* 性能监控 */}
      <PerformanceMonitorUI visible={showPerformanceMonitor} />
    </>
  );
};