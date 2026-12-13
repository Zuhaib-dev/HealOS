import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { HealOSMark, Hospital } from "./Artwork";
import { checkHealth, healthUrl } from "./health";

const endpoint = healthUrl(
  process.env.EXPO_PUBLIC_API_ORIGIN,
  __DEV__ && (Platform.OS === "android" || Platform.OS === "ios")
    ? Platform.OS
    : null,
);

const messages = {
  initial: "Check whether this device can reach your hospital’s HealOS server.",
  checking: "Contacting the HealOS server…",
  connected:
    "The HealOS server responded. Patient sign-in is not available in this preview.",
  failed: "We couldn’t reach HealOS. Check your connection and try again.",
  unconfigured:
    "This preview needs a valid hospital server address before it can connect.",
};

export function App() {
  const [status, setStatus] = useState<keyof typeof messages>(
    endpoint ? "initial" : "unconfigured",
  );
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      current.current?.abort();
      current.current = null;
    };
  }, []);

  async function connect() {
    if (!endpoint || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setStatus("checking");
    const connected = await checkHealth(endpoint, controller);
    if (current.current === controller) {
      current.current = null;
      setStatus(connected ? "connected" : "failed");
    }
  }

  const busy = status === "checking";
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={styles.screen}>
        <ScrollView contentContainerStyle={styles.page}>
          <View style={styles.header}>
            <HealOSMark />
            <Text style={styles.brand}>HealOS</Text>
            <Text style={styles.label}>PREVIEW</Text>
          </View>
          <View style={styles.main}>
            <View style={styles.illustration}>
              <Hospital />
            </View>
            <Text style={styles.label}>PATIENT PORTAL</Text>
            <Text accessibilityRole="header" style={styles.heading}>
              Welcome to HealOS
            </Text>
            <Text accessibilityLiveRegion="polite" style={styles.description}>
              {messages[status]}
            </Text>
          </View>
          {endpoint && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy, disabled: busy }}
              disabled={busy}
              onPress={connect}
              style={({ pressed }) => [
                styles.button,
                (pressed || busy) && styles.pressed,
              ]}
            >
              {busy && <ActivityIndicator color="white" />}
              <Text style={styles.buttonText}>
                {busy
                  ? "Checking…"
                  : status === "initial"
                    ? "Check connection"
                    : "Check again"}
              </Text>
            </Pressable>
          )}
          <Text style={styles.footnote}>
            This check sends no personal health information.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F9F8EF" },
  page: {
    flexGrow: 1,
    alignSelf: "center",
    width: "100%",
    maxWidth: 520,
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  brand: { flexGrow: 1, color: "#103F33", fontSize: 24, fontWeight: "700" },
  label: {
    color: "#6F5722",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.8,
  },
  main: { flexGrow: 1, justifyContent: "center", paddingVertical: 36, gap: 12 },
  illustration: { width: "100%", aspectRatio: 320 / 166, marginBottom: 24 },
  heading: {
    color: "#103F33",
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: -1,
  },
  description: {
    color: "#415E53",
    fontSize: 17,
    lineHeight: 25,
    minHeight: 75,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    minHeight: 56,
    padding: 14,
    borderRadius: 12,
    backgroundColor: "#12553F",
  },
  pressed: { backgroundColor: "#0A392A" },
  buttonText: {
    flexShrink: 1,
    color: "white",
    fontSize: 17,
    fontWeight: "600",
    textAlign: "center",
  },
  footnote: {
    marginTop: 14,
    color: "#526B61",
    textAlign: "center",
    fontSize: 13,
    lineHeight: 19,
  },
});
