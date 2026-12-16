import { type ReactNode } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  FadeInDown,
  ReduceMotion,
} from "react-native-reanimated";
import { motion } from "./theme";

const arrival = FadeInDown.withInitialValues({
  transform: [{ translateY: motion.shift }],
})
  .duration(motion.enter)
  .easing(Easing.bezier(0.23, 1, 0.32, 1))
  .reduceMotion(ReduceMotion.System);

export function Reveal({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Animated.View entering={arrival} style={style}>
      {children}
    </Animated.View>
  );
}
