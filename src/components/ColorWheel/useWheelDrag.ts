import { useMemo, useRef } from 'react';
import { PanResponder } from 'react-native';

type Pick = (dx: number, dy: number, start: boolean) => void;

// Keep the responder stable while the wheel and current color change during a drag.
export function useWheelDrag(size: number, pick: Pick) {
  const latest = useRef({ size, pick });
  latest.current = { size, pick };
  return useMemo(() => {
    let x = 0;
    let y = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: ({ nativeEvent }) => {
        x = nativeEvent.locationX - latest.current.size / 2;
        y = nativeEvent.locationY - latest.current.size / 2;
        latest.current.pick(x, y, true);
      },
      onPanResponderMove: (_, g) => latest.current.pick(x + g.dx, y + g.dy, false),
    }).panHandlers;
  }, []);
}
