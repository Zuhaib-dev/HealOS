import { Component, useEffect, useState, type ReactNode } from "react";
import { Linking, Platform, View, Text } from "react-native";
import Constants from "expo-constants";
import * as SplashScreen from "expo-splash-screen";
import { Action } from "./Form";
import { checkRelease, type ReleaseStatus } from "./release";
import { typography } from "./theme";

type Props = { origin: string | null; children: ReactNode };
const android = Constants.expoConfig?.android;
const build = android?.versionCode;
const production =
  Platform.OS === "android" && android?.package === "com.healos.patient";
class FailureBoundary extends Component<Props> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    void SplashScreen.hideAsync().catch(() => undefined);
    if (!this.props.origin || !build || Platform.OS !== "android" || __DEV__)
      return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    void fetch(this.props.origin + "/mobile-release/failure", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
      body: JSON.stringify({ kind: "render", build }),
    })
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
  }
  render() {
    return this.state.failed ? (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Text style={typography.body}>
          Close and reopen HealOS. If you were paying, check the original bill
          before retrying.
        </Text>
      </View>
    ) : (
      this.props.children
    );
  }
}
export function ReleaseGuard({ origin, children }: Props) {
  const [status, setStatus] = useState<ReleaseStatus>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!production || !build || !origin) return;
    let alive = true;
    void checkRelease(origin, build).then((value) => {
      if (alive) setStatus(value);
    });
    return () => {
      alive = false;
    };
  }, [origin]);
  useEffect(() => {
    if (status === "required" || status === "available")
      void SplashScreen.hideAsync().catch(() => undefined);
  }, [status]);
  if (production && build && origin && !status) return null;
  if (status === "required" || status === "available")
    return (
      <View style={{ flex: 1, padding: 24, justifyContent: "center", gap: 14 }}>
        <Text style={typography.section}>
          {status === "required"
            ? "Update HealOS to continue"
            : "An update is available"}
        </Text>
        <Action
          label="Get the latest Android app"
          onPress={() =>
            void Linking.openURL(
              "https://github.com/Zuhaib-dev/HealOS/releases/latest",
            ).catch(() => setError(true))
          }
        />
        {error && (
          <Text>Open the installation page on the HealOS website.</Text>
        )}
        {status === "available" && (
          <Action
            secondary
            label="Later"
            onPress={() => setStatus("current")}
          />
        )}
      </View>
    );
  return <FailureBoundary origin={origin}>{children}</FailureBoundary>;
}
