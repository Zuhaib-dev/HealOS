import { Icon, type IconName } from "./Artwork";
import { color, layout, typography } from "./theme";
import Animated, { useReducedMotion } from "react-native-reanimated";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";

export function Field({
  label,
  secureTextEntry,
  ...props
}: TextInputProps & { label: string }) {
  const [focused, focus] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.frame, focused && styles.focused]}>
        <TextInput
          style={styles.input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={color.placeholder}
          selectionColor={color.focus}
          secureTextEntry={secureTextEntry && !show}
          {...props}
          onFocus={(e) => {
            focus(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            focus(false);
            setShow(false);
            props.onBlur?.(e);
          }}
        />
        {secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={show ? "Hide password" : "Show password"}
            style={styles.reveal}
            onPress={() => setShow(!show)}
          >
            <Icon name={show ? "hide" : "show"} size={19} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

export function Action({
  label,
  onPress,
  secondary = false,
  busy = false,
  disabled = false,
  icon,
  tone = "normal",
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  tone?: "normal" | "danger";
}) {
  const [down, setDown] = useState(false);
  const reduced = useReducedMotion();
  return (
    <Animated.View
      style={{
        flexShrink: 1,
        transitionProperty: "transform",
        transitionDuration: reduced ? 0 : 110,
        transform: [{ scale: down && !reduced ? 0.97 : 1 }],
      }}
    >
      <Pressable
        onPressIn={() => setDown(true)}
        onPressOut={() => setDown(false)}
        android_ripple={{ color: secondary ? color.mint : color.onDarkRule }}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: busy || disabled, busy }}
        disabled={busy || disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.action,
          secondary ? styles.outline : styles.primary,
          tone === "danger" &&
            (secondary ? styles.dangerOutline : styles.danger),
          (pressed || disabled) && styles.dim,
        ]}
      >
        {busy ? (
          <ActivityIndicator
            accessibilityLabel="Working"
            color={secondary ? color.accent : color.surface}
          />
        ) : (
          <>
            {icon && (
              <Icon
                name={icon}
                size={20}
                tint={
                  secondary
                    ? tone === "danger"
                      ? color.danger
                      : color.accent
                    : color.inverse
                }
              />
            )}
            <Text
              style={[
                secondary ? styles.link : styles.primaryText,
                secondary && tone === "danger" && styles.dangerText,
              ]}
            >
              {label}
            </Text>
          </>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: typography.label,
  frame: {
    backgroundColor: color.surface,
    borderColor: color.field,
    borderRadius: 14,
    borderWidth: 1,
    padding: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  focused: { borderColor: color.focus, borderWidth: 2, padding: 0 },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
    fontFamily: "DMSans_400Regular",
    fontSize: 17,
    color: color.ink,
  },
  reveal: {
    width: layout.target,
    minHeight: layout.target,
    alignItems: "center",
    justifyContent: "center",
  },
  action: {
    flexDirection: "row",
    gap: 8,
    borderRadius: 13,
    overflow: "hidden",
    justifyContent: "center",
    alignItems: "center",
    minHeight: 48,
    paddingHorizontal: 12,
    minWidth: 48,
    maxWidth: "100%",
  },
  outline: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
  },
  primary: {
    backgroundColor: color.accent,
    minHeight: 54,
    padding: 14,
    borderRadius: 13,
  },
  primaryText: {
    color: color.inverse,
    flexShrink: 1,
    fontSize: 16,
    fontFamily: "DMSans_700Bold",
    textAlign: "center",
  },
  link: {
    flexShrink: 1,
    fontSize: 15,
    fontFamily: "DMSans_600SemiBold",
    color: color.accent,
    textAlign: "center",
  },
  danger: { backgroundColor: color.danger },
  dangerOutline: { backgroundColor: color.dangerWash },
  dangerText: { color: color.danger },
  dim: { opacity: 0.68 },
});
