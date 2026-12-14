import { color } from "./theme";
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
            <Text style={styles.link}>{show ? "Hide" : "Show"}</Text>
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
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        !secondary && styles.primary,
        (pressed || disabled) && styles.dim,
      ]}
    >
      {busy ? (
        <ActivityIndicator
          accessibilityLabel="Working"
          color={secondary ? color.accent : color.surface}
        />
      ) : (
        <Text style={secondary ? styles.link : styles.primaryText}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: { fontSize: 15, fontWeight: "600", color: color.ink },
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
    fontSize: 17,
    color: color.ink,
  },
  reveal: { padding: 12, minHeight: 48, justifyContent: "center" },
  action: {
    justifyContent: "center",
    alignItems: "center",
    minHeight: 48,
    paddingHorizontal: 12,
    minWidth: 48,
    maxWidth: "100%",
  },
  primary: {
    backgroundColor: color.accent,
    minHeight: 54,
    padding: 14,
    borderRadius: 16,
  },
  primaryText: {
    color: color.surface,
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
  },
  link: {
    fontSize: 15,
    fontWeight: "600",
    color: color.accent,
    textAlign: "center",
  },
  dim: { opacity: 0.6 },
});
