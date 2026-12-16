import { RefreshCw } from 'lucide-react-native';
import { useMemo, type ReactElement } from 'react';
import { Platform, RefreshControl, StyleSheet, type ScrollViewProps } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from './ui';

type ScrollProps = Pick<ScrollViewProps, 'refreshControl' | 'onScroll' | 'scrollEventThrottle' | 'overScrollMode' | 'alwaysBounceVertical'>;
type Props = {
  onRefresh: () => void;
  loading?: boolean;
  children: (props: ScrollProps) => ReactElement;
};

// iOS already moves its content with the finger. Give Android the same elasticity
// without depending on the device's overscroll visual or the length of the list.
export function PullToRefresh({ children, onRefresh, loading = false }: Props) {
  const reduceMotion = useReducedMotion();
  if (Platform.OS !== 'android' || reduceMotion) {
    return children({
      alwaysBounceVertical: true,
      refreshControl: <RefreshControl refreshing={loading} onRefresh={onRefresh}
        tintColor={colors.lavender} colors={[colors.lavender]} progressBackgroundColor={colors.panel} />,
    });
  }
  return <ElasticPull onRefresh={onRefresh} loading={loading}>{children}</ElasticPull>;
}

const threshold = 84;

function ElasticPull({ children, onRefresh, loading }: Props) {
  const atTop = useSharedValue(true);
  const pulling = useSharedValue(false);
  const distance = useSharedValue(0);
  const gesture = useMemo(() => {
    const pan = Gesture.Pan().maxPointers(1).activeOffsetY(10).failOffsetY(-8).failOffsetX([-24, 24])
      .onBegin(() => {
        pulling.set(atTop.get() && !loading);
      })
      .onUpdate(event => {
        if (!pulling.get()) return;
        const drag = Math.max(event.translationY, 0);
        distance.set(112 * drag / (140 + drag));
      })
      .onEnd((event, success) => {
        if (success && pulling.get() && event.translationY >= threshold) scheduleOnRN(onRefresh);
      })
      .onFinalize(() => {
        pulling.set(false);
        distance.set(withSpring(0, { stiffness: 260, damping: 22, mass: 0.85 }));
      });
    return Gesture.Simultaneous(Gesture.Native(), pan);
  }, [atTop, distance, loading, onRefresh, pulling]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: distance.get() }] }));
  const indicator = useAnimatedStyle(() => {
    const y = distance.get();
    const progress = Math.min(1, Math.max(0, y / 42));
    return {
      opacity: progress,
      transform: [{ translateY: y / 2 - 10 }, { rotate: (progress * 225) + 'deg' }],
    };
  });
  return <GestureHandlerRootView style={pull.frame}>
    <Animated.View pointerEvents="none" style={[pull.indicator, indicator]}>
      <RefreshCw size={20} color={colors.lavender} />
    </Animated.View>
    <Animated.View style={[pull.frame, slide]}>
      <GestureDetector gesture={gesture}>
        {children({
          overScrollMode: 'never', scrollEventThrottle: 16,
          onScroll: event => atTop.set(event.nativeEvent.contentOffset.y <= 0),
        })}
      </GestureDetector>
    </Animated.View>
  </GestureHandlerRootView>;
}

const pull = StyleSheet.create({
  frame: { flex: 1, overflow: 'hidden' },
  indicator: { position: 'absolute', alignSelf: 'center', top: 0 },
});
