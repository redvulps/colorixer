import { type ExpoWebGLRenderingContext, GLView } from 'expo-gl';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, PixelRatio, StyleSheet, Text, View } from 'react-native';

import { type Ball, PathTracer, type TracedScene } from './pathTracer';
import { ShadingSphere } from './ShadingSphere';

import { useReduceMotion } from '@/src/hooks/useReduceMotion';
import { t } from '@/src/i18n';
import { radius, shadows, colors as tokens, type } from '@/src/theme/tokens';
import type { Look, Vec3 } from '@/src/utils/sphereScene';
import { oklabGray, type ShadingTone } from '@/src/utils/studio';
import type { Box } from '@/src/utils/studioLayout';

/** Traced pixels per dp. The picture is soft, so more would only cost battery. */
const TRACE_SCALE = 1.5;
/** Share of the way the sphere covers each frame while it moves to a new place */
const GLIDE = 0.22;
const HANDLE = 28;
/** Quiet time, in ms, after which a new window size gets a new drawing surface */
const SETTLE = 200;
/** A picture that is ready sooner than this, in ms, does not show how far it is */
const QUICK = 300;

/** Linear light at places all over the sphere, and the scene that gave it */
export interface LitScene {
  places: Vec3[];
  scene: TracedScene;
}

interface SphereStageProps {
  width: number;
  height: number;
  scene: TracedScene;
  /** The scene that the palette should follow */
  toned: TracedScene;
  /** Gets the light of that scene, or null where the GPU cannot trace it */
  onLight: (light: LitScene | null) => void;
  /** Stand in for the picture where the GPU cannot trace it */
  tones?: ShadingTone[];
  ball: Ball;
  look: Look;
  /** Marks where the light hits the sphere */
  handle: boolean;
  /** Where to show how much of the picture is done */
  progress: Box;
}

/** The sphere, its floor and its light, path traced on the GPU behind the Studio controls */
export function SphereStage({
  width,
  height,
  scene,
  toned,
  onLight,
  tones,
  ball,
  look,
  handle,
  progress,
}: SphereStageProps) {
  const reduceMotion = useReduceMotion();
  const [failed, setFailed] = useState(false);
  const [contexts, setContexts] = useState(0);
  const [surface, setSurface] = useState({ width, height });
  const tracer = useRef<PathTracer | null>(null);
  const request = useRef(0);
  const shown = useRef(ball);
  const target = useRef({ scene, ball, look, reduceMotion });
  const place = (at: Ball) => {
    const { x, y } = target.current.scene.highlight;
    return { x: at.cx + x * at.r - HANDLE / 2, y: at.cy + y * at.r - HANDLE / 2 };
  };
  const tonedKey = JSON.stringify(toned);
  const litKey = useRef('');
  const showProgress = useRef<(percent: number) => void>(undefined);
  const busySince = useRef<number>(undefined);
  const mark = useRef(new Animated.ValueXY(place(ball))).current;

  const tick = useRef(() => {});
  const schedule = () => {
    if (!request.current) request.current = requestAnimationFrame(() => tick.current());
  };
  tick.current = () => {
    request.current = 0;
    const engine = tracer.current;
    const { scene: next, ball: goal, look: shownLook, reduceMotion: jump } = target.current;
    const from = shown.current;
    if (from !== goal) {
      const left = Math.hypot(goal.cx - from.cx, goal.cy - from.cy, goal.r - from.r);
      shown.current =
        jump || !engine || left < 0.5
          ? goal
          : {
              cx: from.cx + (goal.cx - from.cx) * GLIDE,
              cy: from.cy + (goal.cy - from.cy) * GLIDE,
              r: from.r + (goal.r - from.r) * GLIDE,
            };
      if (left > 0) engine?.restart();
    }
    mark.setValue(place(shown.current));
    if (!engine) return;
    engine.draw(next, shown.current, shownLook);
    const now = performance.now();
    busySince.current = engine.done ? undefined : (busySince.current ?? now);
    const slow = now - (busySince.current ?? now) > QUICK;
    showProgress.current?.(slow ? Math.floor(100 * engine.progress) : 100);
    if (litKey.current !== tonedKey) {
      litKey.current = tonedKey;
      onLight({ places: engine.light(toned), scene: toned });
    }
    if (!engine.done || shown.current !== goal) schedule();
  };

  const sceneKey = JSON.stringify(scene);
  useEffect(() => {
    target.current = { ...target.current, scene };
    tracer.current?.restart();
    schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key stands for the scene
  }, [sceneKey, contexts]);

  useEffect(schedule, [tonedKey, contexts]);

  useEffect(() => {
    target.current = { ...target.current, ball, look, reduceMotion };
    schedule();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the numbers stand for the ball and the look
  }, [ball.cx, ball.cy, ball.r, look.hueShift, look.contrast, look.bw, reduceMotion, contexts]);

  useEffect(
    () => () => {
      cancelAnimationFrame(request.current);
      request.current = 0;
      tracer.current = null;
    },
    [],
  );

  // Each surface costs a GPU context and a shader build, so a window being resized waits
  useEffect(() => {
    if (surface.width === width && surface.height === height) return;
    const timer = setTimeout(() => {
      tracer.current = null;
      setSurface({ width, height });
    }, SETTLE);
    return () => clearTimeout(timer);
  }, [width, height, surface]);

  // Android makes a new context each time the view comes back to the screen
  const onContextCreate = (gl: ExpoWebGLRenderingContext) => {
    try {
      const density = gl.drawingBufferWidth / surface.width;
      tracer.current = new PathTracer(gl, density, Math.min(TRACE_SCALE, PixelRatio.get()));
      setContexts((n) => n + 1);
    } catch (error) {
      if (__DEV__) console.warn('Path tracer unavailable', error);
      setFailed(true);
      onLight(null);
    }
  };

  const gray = (hex: string) => (look.bw ? oklabGray(hex) : hex);

  return (
    <View
      style={[StyleSheet.absoluteFill, failed && { backgroundColor: gray(scene.floor) }]}
      pointerEvents="none"
    >
      {failed ? (
        <View
          testID="studio-still"
          style={[styles.still, { left: ball.cx - ball.r, top: ball.cy - ball.r }]}
        >
          {tones && (
            <ShadingSphere
              tones={tones.map((tone) => gray(tone.hex))}
              size={2 * ball.r}
              lightSize={scene.lightSize}
              highlight={scene.highlight}
            />
          )}
        </View>
      ) : (
        <GLView
          key={`${surface.width}x${surface.height}`}
          testID="studio-path-tracer"
          style={surface}
          msaaSamples={0}
          onContextCreate={onContextCreate}
        />
      )}
      {!failed && <Progress show={showProgress} box={progress} />}
      {handle && (
        <Animated.View style={[styles.handle, { transform: mark.getTranslateTransform() }]}>
          <View style={[styles.dot, { backgroundColor: gray(scene.light) }]} />
        </Animated.View>
      )}
    </View>
  );
}

/** Keeps the percentage to itself, so a new one does not render the whole stage */
function Progress({
  show,
  box: { x, y, width, height },
}: {
  show: React.RefObject<((percent: number) => void) | undefined>;
  box: Box;
}) {
  const [percent, setPercent] = useState(100);
  useEffect(() => {
    show.current = setPercent;
    return () => {
      show.current = undefined;
    };
  }, [show]);
  if (percent === 100) return null;
  return (
    <View
      testID="studio-progress"
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={t('studio.progress')}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.progress, { left: x, top: y, width, height }]}
    >
      <Text style={styles.percent}>{percent}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    backgroundColor: tokens.glass,
  },
  percent: {
    ...type.labelTab,
    fontVariant: ['tabular-nums'],
    color: tokens.textOnPrimary,
  },
  still: {
    position: 'absolute',
  },
  handle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: HANDLE,
    height: HANDLE,
    borderRadius: HANDLE / 2,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.thumb,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
});
