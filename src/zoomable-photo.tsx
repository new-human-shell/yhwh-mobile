import { useLayoutEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GestureDetector, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { boundPhoto, photoBounds, zoomPhoto } from './photo-geometry';

const fitted = { x: 0, y: 0, scale: 1 };

export function ZoomablePhoto({ width, height, active, turns, sourceSize, onZoomChange, children }: {
  width: number; height: number; active: boolean; turns: number;
  sourceSize?: { width: number; height: number };
  onZoomChange: (zoomed: boolean) => void;
  children: ReactNode;
}) {
  const bounds = photoBounds(width, height, turns, sourceSize);
  const transform = useSharedValue(fitted);
  const focal = useSharedValue<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => {
    transform.set(fitted);
    focal.set(null);
  }, [active, width, height, turns, transform, focal]);

  useAnimatedReaction(() => active ? transform.get().scale > 1 : null, (zoomed, previous) => {
    if (zoomed !== null && zoomed !== previous) scheduleOnRN(onZoomChange, zoomed);
  });

  const pinch = usePinchGesture({
    enabled: active,
    onActivate: event => {
      'worklet';
      cancelAnimation(transform);
      focal.set({ x: event.focalX, y: event.focalY });
    },
    onUpdate: event => {
      'worklet';
      if (event.numberOfPointers !== 2) {
        focal.set(null);
        return;
      }
      const next = { x: event.focalX, y: event.focalY };
      transform.set(zoomPhoto(bounds, transform.get(), event.scaleChange, focal.get() ?? next, next));
      focal.set(next);
    },
    onDeactivate: () => {
      'worklet';
      if (transform.get().scale < 1.04) transform.set(withTiming(fitted, { duration: 120 }));
    },
  });

  // At fit, leave one finger to the pager and capture the second finger
  // before horizontal scrolling can steal the pinch. The pinch handles
  // both scaling and translation while both fingers are down.
  const minPointers = useDerivedValue<number>(() => transform.get().scale > 1 ? 1 : 2);
  const pan = usePanGesture({
    enabled: active, minPointers, minDistance: 0,
    onUpdate: event => {
      'worklet';
      if (event.numberOfPointers !== 1 || (!event.changeX && !event.changeY)) return;
      const { scale, x, y } = transform.get();
      if (scale > 1) transform.set(boundPhoto(bounds, { scale, x: x + event.changeX, y: y + event.changeY }));
    },
  });
  const doubleTap = useTapGesture({
    enabled: active, numberOfTaps: 2, maxDelay: 300, maxDistance: 12,
    onActivate: event => {
      'worklet';
      const target = transform.get().scale > 1 ? fitted : zoomPhoto(bounds, fitted, 2.5, event);
      transform.set(withTiming(target, { duration: 180 }));
    },
  });
  const gesture = useSimultaneousGestures(pinch, pan, doubleTap);
  const movement = useAnimatedStyle(() => {
    const { scale, x, y } = boundPhoto(bounds, transform.get());
    return { transform: [{ translateX: x }, { translateY: y }, { scale }, { rotate: (turns * 90) + 'deg' }] };
  });

  return <GestureDetector gesture={gesture}>
    <View style={[photo.frame, { width, height }]}>
      <Animated.View style={[turns % 2 ? { width: height, height: width } : { width, height }, movement]}>
        {children}
      </Animated.View>
    </View>
  </GestureDetector>;
}

const photo = StyleSheet.create({
  frame: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
});
