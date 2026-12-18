import { useEffect, useRef, useState } from "react";
import Constants, { ExecutionEnvironment } from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Linking, Platform, StyleSheet, Text, View } from "react-native";
import { Action } from "./Form";
import { Icon } from "./Artwork";
import { alertChannel, clearReminder } from "./VisitTools";
import { color, typography, layout } from "./theme";
import type { PatientSession } from "./session";
import {
  alertPlan,
  saveChoice,
  savedChoices,
  type Choice,
} from "./alert-choice";

const projectId =
  Constants.easConfig?.projectId ?? process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;
const supported =
  Platform.OS !== "web" &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
  !!projectId;
const key = "healos.alerts.choices.v1";
const options = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

async function remember(scope: string, value: Choice) {
  const raw = await SecureStore.getItemAsync(key, options);
  await SecureStore.setItemAsync(key, saveChoice(raw, scope, value), options);
}

export function PatientAlerts({
  session,
  welcome = false,
}: {
  session: PatientSession;
  welcome?: boolean;
}) {
  const scope = session.alertScope();
  const [mode, setMode] = useState<
    "hidden" | "offer" | "enabled" | "disabled" | "blocked" | "failed"
  >("hidden");
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const active = useRef(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!supported || !scope || !projectId) return;
    let current = true;
    active.current = true;
    async function load(account: string, project: string) {
      const [remote, n, raw] = await Promise.all([
        session.notifications(),
        alertChannel(),
        SecureStore.getItemAsync(key, options),
      ]);
      const permission = await n.getPermissionsAsync();
      if (!current || session.alertScope() !== account) return;
      const choice = savedChoices(raw).find(([id]) => id === account)?.[1];
      const plan = alertPlan(remote, permission, choice);
      if (plan === "revoke") {
        await session.notifications(null);
        await remember(account, "off");
      } else if (plan === "restore" && welcome) {
        const token = await n.getExpoPushTokenAsync({ projectId: project });
        if (!current || session.alertScope() !== account) return;
        const registered = await session.notifications(token.data);
        if (!registered.enabled) throw Error();
      } else if (plan === "enabled") {
        if (Platform.OS === "android") await session.useAlertChannel();
        if (!choice) await remember(account, "on");
      }
      if (!current || session.alertScope() !== account) return;
      if (plan === "enabled" || (plan === "restore" && welcome)) {
        setMode(welcome ? "hidden" : "enabled");
        await clearReminder(false).catch(() => undefined);
      } else if (welcome) setMode(plan === "offer" ? "offer" : "hidden");
      else if (remote.available)
        setMode(
          !permission.granted && !permission.canAskAgain
            ? "blocked"
            : "disabled",
        );
      else if (remote.enabled && plan !== "revoke") setMode("enabled");
    }
    void load(scope, projectId).catch(() => {
      if (current && !welcome) setMode("failed");
    });
    return () => {
      current = false;
      active.current = false;
    };
  }, [scope, session, welcome, attempt]);

  async function change(action: "on" | "off" | "later") {
    if (!scope || !projectId || working.current) return;
    working.current = true;
    setBusy(true);
    setError(false);
    try {
      if (action !== "on") {
        if (action === "off") await session.notifications(null);
        await remember(scope, "off");
        setMode(welcome ? "hidden" : "disabled");
        return;
      }
      const n = await alertChannel();
      if (!active.current || session.alertScope() !== scope) return;
      const permission = await session.withPrivatePicker(async () => {
        const existing = await n.getPermissionsAsync();
        return existing.granted || !existing.canAskAgain
          ? existing
          : n.requestPermissionsAsync();
      });
      if (!permission.granted) {
        await remember(scope, "off");
        setMode(
          welcome ? "hidden" : permission.canAskAgain ? "disabled" : "blocked",
        );
        return;
      }
      const token = await n.getExpoPushTokenAsync({ projectId });
      if (!active.current || session.alertScope() !== scope) return;
      const result = await session.notifications(token.data);
      if (!result.enabled) throw Error();
      await remember(scope, "on");
      await clearReminder(false).catch(() => undefined);
      setMode(welcome ? "hidden" : "enabled");
    } catch {
      if (active.current) setError(true);
    } finally {
      working.current = false;
      if (active.current) setBusy(false);
    }
  }
  if (mode === "hidden") return null;
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Icon name="bell" size={20} />
        <Text style={[typography.label, { flex: 1 }]}>
          {welcome ? "Get care reminders?" : "Care notifications"}
        </Text>
      </View>
      <Text style={typography.caption}>
        {mode === "blocked"
          ? "Allow notifications in your phone settings, then return and tap Turn on alerts."
          : mode === "failed"
            ? "Couldn’t check notification settings."
            : "Get visit reminders, replies, results, billing updates and hospital notices. Alerts hide message text and clinical details."}
      </Text>
      {mode === "failed" && (
        <Action
          secondary
          label="Retry notification settings"
          onPress={() => {
            setMode("hidden");
            retry((n) => n + 1);
          }}
        />
      )}
      {mode === "blocked" && (
        <Action
          secondary
          label="Open phone settings"
          disabled={busy}
          onPress={() =>
            void Linking.openSettings().catch(() => setError(true))
          }
        />
      )}
      {mode !== "failed" && (
        <Action
          secondary={!welcome}
          label={mode === "enabled" ? "Turn off alerts" : "Turn on alerts"}
          busy={busy}
          onPress={() => void change(mode === "enabled" ? "off" : "on")}
        />
      )}
      {welcome && (
        <Action
          secondary
          disabled={busy}
          label="Not now"
          onPress={() => void change("later")}
        />
      )}
      {error && (
        <Text accessibilityRole="alert" style={{ color: color.danger }}>
          Couldn’t update alerts. Check your connection and try again.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  box: {
    marginTop: 10,
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: layout.radius,
    padding: 16,
    gap: 9,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
});
