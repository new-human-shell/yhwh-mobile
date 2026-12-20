import type { CellRendererProps } from '@react-native/virtualized-lists';
import { createContext, useContext, useEffect, useRef, useState, type ReactElement } from 'react';
import { Animated, FlatList, RefreshControl, type FlatListProps, type LayoutRectangle } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { confirmLongPress, longPressDelay } from './long-press';
import { colors } from './ui';

type Position = { from: number; to: number; height: number };
type Drag = Position & { scroll: number; dy: number; moved: boolean };
type Controls = {
  position?: Position;
  translate: Animated.Value;
  rows: Map<number, LayoutRectangle>;
  start: (index: number) => void;
  update: (dy: number) => void;
  finish: (cancelled: boolean, select?: () => void) => void;
};
const Context = createContext<Controls | null>(null);

// The same gesture owns pickup, movement and release. In particular, a
// Pressable cancelling its press when the finger leaves must not stop a drag.
export function DragTarget({ index, select, children }: {
  index: number; select?: () => void; children: ReactElement;
}) {
  const drag = useContext(Context)!;
  // The cell moves under the finger. Its local coordinates move too, so
  // measure the displacement on the screen, including the final touch.
  const origin = useRef(0);
  const pan = usePanGesture({
    activateAfterLongPress: longPressDelay, maxPointers: 1, disableReanimated: true,
    onActivate: event => {
      origin.current = event.absoluteY;
      drag.start(index);
    },
    onUpdate: event => drag.update(event.absoluteY - origin.current),
    onDeactivate: event => {
      if (!event.canceled) drag.update(event.absoluteY - origin.current);
      drag.finish(event.canceled, select);
    },
  });
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}

function Cell({ index, children, onLayout, onFocusCapture, style }: CellRendererProps<unknown>) {
  const { rows, translate, position } = useContext(Context)!;
  const active = index === position?.from;
  let shift = 0;
  if (position) {
    const { from, to, height } = position;
    if (index > from && index <= to) shift = -height;
    if (index < from && index >= to) shift = height;
  }
  return <Animated.View onFocusCapture={onFocusCapture} onLayout={event => {
    rows.set(index, event.nativeEvent.layout);
    onLayout?.(event);
  }} style={[style, active ? { zIndex: 1, backgroundColor: colors.selected, transform: [{ translateY: translate }] }
    : { transform: [{ translateY: shift }] }]}>
    {children}
  </Animated.View>;
}

export function DragList<T>({ onMove, onRefresh, refreshing, ...props }: FlatListProps<T> & {
  onMove: (from: number, to: number) => void;
}) {
  const list = useRef<FlatList<T>>(null);
  const drag = useRef<Drag | undefined>(undefined);
  const [position, setPosition] = useState<Position>();
  const [rows] = useState(() => new Map<number, LayoutRectangle>());
  const [translate] = useState(() => new Animated.Value(0));
  const scroll = useRef(0);
  const viewport = useRef(0);
  const content = useRef(0);
  const count = props.data?.length ?? 0;

  function start(index: number) {
    const row = rows.get(index);
    if (!row || drag.current) return;
    confirmLongPress();
    translate.setValue(0);
    const initial = { from: index, to: index, height: row.height };
    drag.current = { ...initial, scroll: scroll.current, dy: 0, moved: false };
    setPosition(initial);
  }

  function update(dy: number) {
    const current = drag.current;
    if (!current) return;
    current.dy = dy;
    const delta = dy + scroll.current - current.scroll;
    translate.setValue(delta);
    if (Math.abs(delta) > 8) current.moved = true;
    // Use measured sizes, since names can wrap to several lines.
    const { from, height } = current;
    const direction = delta < 0 ? -1 : 1;
    let distance = Math.abs(delta);
    let to = from;
    while (to + direction >= 0 && to + direction < count) {
      const neighbor = rows.get(to + direction);
      if (!neighbor || distance < neighbor.height / 2) break;
      distance -= neighbor.height;
      to += direction;
    }
    if (current.to !== to) {
      current.to = to;
      setPosition({ from, to, height });
    }
  }

  function finish(cancelled: boolean, select?: () => void) {
    const current = drag.current;
    drag.current = undefined;
    translate.setValue(0);
    setPosition(undefined);
    if (cancelled || !current) return;
    if (current.from !== current.to) onMove(current.from, current.to);
    else if (!current.moved) select?.();
  }

  const from = position?.from;
  useEffect(() => {
    if (from === undefined) return;
    const timer = setInterval(() => {
      const current = drag.current;
      const row = rows.get(from);
      if (!current || !row || !current.moved) return;
      const y = row.y - current.scroll + current.dy + row.height / 2;
      const speed = y < 44 ? -8 : y > viewport.current - 44 ? 8 : 0;
      if (!speed) return;
      const offset = Math.max(0, Math.min(scroll.current + speed, content.current - viewport.current));
      if (offset !== scroll.current) list.current?.scrollToOffset({ offset, animated: false });
    }, 24);
    return () => clearInterval(timer);
  }, [from, rows]);

  return <GestureHandlerRootView style={{ flex: 1 }}>
    <Context.Provider value={{ rows, translate, position, start, update, finish }}>
      <FlatList {...props} ref={list} CellRendererComponent={Cell} removeClippedSubviews={false}
        refreshControl={onRefresh ? <RefreshControl enabled={!position} refreshing={!!refreshing}
          onRefresh={onRefresh} colors={[colors.lavender]} progressBackgroundColor={colors.panel}
          tintColor={colors.lavender} /> : undefined}
        scrollEnabled={!position} scrollEventThrottle={16}
        onLayout={event => { viewport.current = event.nativeEvent.layout.height; }}
        onContentSizeChange={(_, height) => { content.current = height; }}
        onScroll={event => {
          scroll.current = event.nativeEvent.contentOffset.y;
          if (drag.current) update(drag.current.dy);
        }} />
    </Context.Provider>
  </GestureHandlerRootView>;
}
