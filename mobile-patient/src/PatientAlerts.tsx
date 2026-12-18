import { useEffect, useRef, useState } from "react";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform, StyleSheet, Text, View } from "react-native";
import { Action } from "./Form";
import { clearReminder, permitNotifications } from "./VisitTools";
import { color } from "./theme";
import type { PatientSession } from "./session";

export function PatientAlerts({ session }: { session: PatientSession }) {
  const projectId =
    Constants.easConfig?.projectId ?? process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;
  const supported =
    Platform.OS !== "web" &&
    Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
    Boolean(projectId);
  const [enabled, setEnabled] = useState<boolean>();
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const working = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    if (supported) {
      void session
        .notifications()
        .then(async (result) => {
          if (result.enabled) {
            const notifications = await import("expo-notifications");
            const permissions = await notifications.getPermissionsAsync();
            if (active.current && !permissions.granted)
              result = await session.notifications(null);
          }
          if (active.current) {
            setEnabled(result.enabled);
            setAvailable(result.available);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      active.current = false;
    };
  }, [session, supported]);
  async function change() {
    if (!projectId || working.current) return;
    working.current = true;
    setError(false);
    setBusy(true);
    try {
      const token = enabled
        ? null
        : await session.withPrivatePicker(async () => {
            const notifications = await permitNotifications();
            return (await notifications.getExpoPushTokenAsync({ projectId }))
              .data;
          });
      if (!active.current) return;
      const result = await session.notifications(token);
      if (result.enabled) await clearReminder(false).catch(() => undefined);
      setEnabled(result.enabled);
      setAvailable(result.available);
    } catch {
      if (active.current) setError(true);
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  if (!available && !enabled) return null;
  return (
    <View style={styles.box}>
      <Text style={styles.copy}>
        Alerts for replies, reports, visits, bills and hospital announcements.
        Alerts omit message and visit details.
      </Text>
      <Action
        secondary
        label={enabled ? "Turn off alerts" : "Turn on alerts"}
        busy={busy}
        onPress={() => void change()}
      />
      {error && (
        <Text accessibilityRole="alert" style={styles.copy}>
          Couldn’t update alerts. Check notification permissions or try again.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  box: {
    backgroundColor: color.surface,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  copy: { color: color.muted, fontSize: 14, lineHeight: 20 },
});
