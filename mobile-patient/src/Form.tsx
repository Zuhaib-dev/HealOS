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
  const [show, setShow] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.frame}>
        <TextInput
          style={styles.input}
          accessibilityLabel={label}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor="#68786E"
          selectionColor="#12684F"
          secureTextEntry={secureTextEntry && !show}
          {...props}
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
          color={secondary ? "#12553F" : "white"}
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
  label: { fontSize: 15, fontWeight: "600", color: "#183E33" },
  frame: {
    backgroundColor: "#FFFEF9",
    borderColor: "#9CAFA3",
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
    fontSize: 17,
    color: "#13382D",
  },
  reveal: { padding: 12, minHeight: 48, justifyContent: "center" },
  action: {
    justifyContent: "center",
    alignItems: "center",
    minHeight: 48,
    paddingHorizontal: 8,
  },
  primary: {
    backgroundColor: "#12553F",
    minHeight: 54,
    padding: 14,
    borderRadius: 12,
  },
  primaryText: {
    color: "white",
    fontSize: 17,
    fontWeight: "700",
    textAlign: "center",
  },
  link: {
    fontSize: 15,
    fontWeight: "600",
    color: "#12553F",
    textAlign: "center",
  },
  dim: { opacity: 0.6 },
});
