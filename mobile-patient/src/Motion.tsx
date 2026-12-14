import { useEffect, useState, type ReactNode } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { motion } from "./theme";

// Native-driver transition. Start at a readable opacity even before settings load.
export function Reveal({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const [progress] = useState(() => new Animated.Value(1));
  useEffect(() => {
    let active = true;
    let started = false;
    const finish = (reduce: boolean) => {
      if (!active) return;
      if (reduce) {
        progress.stopAnimation();
        progress.setValue(1);
        return;
      }
      if (started) return;
      started = true;
      progress.setValue(0.55);
      Animated.timing(progress, {
        toValue: 1,
        duration: motion.enter,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
        isInteraction: false,
      }).start();
    };
    void AccessibilityInfo.isReduceMotionEnabled()
      .then(finish)
      .catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener(
      "reduceMotionChanged",
      finish,
    );
    return () => {
      active = false;
      subscription.remove();
      progress.stopAnimation();
    };
  }, [progress]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [motion.shift, 0],
              }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
