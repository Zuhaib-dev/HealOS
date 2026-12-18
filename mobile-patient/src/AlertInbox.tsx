import { useEffect, useState } from "react";
import {
  ScrollView,
  Text,
  Pressable,
  Platform,
  View,
  TextInput,
} from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { alertKind, type AlertKind } from "@healos/shared";
import { alertChannel, permitNotifications, clearReminder } from "./VisitTools";
import { Action } from "./Form";
import { color, typography } from "./theme";
import { AuthError, type PatientSession } from "./session";

export function useAlertTap(
  session: PatientSession,
  paused: boolean,
  go: (kind: AlertKind) => void,
) {
  useEffect(() => {
    if (
      Platform.OS === "web" ||
      Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    )
      return;
    let active = true;
    void alertChannel()
      .then(async (n) => {
        if (!active) return;
        if (Platform.OS === "android") await session.useAlertChannel();
        const remote = await session.notifications();
        if (!active || !remote.enabled || !remote.available) return;
        const permission = await n.getPermissionsAsync();
        if (!active) return;
        if (permission.granted) await clearReminder(false);
        else await session.notifications(null);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [session]);
  useEffect(() => {
    if (
      Platform.OS === "web" ||
      Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    )
      return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void alertChannel()
      .then((n) => {
        if (!active) return;
        n.setNotificationHandler({
          handleNotification: async () => ({
            shouldPlaySound: true,
            shouldShowBanner: true,
            shouldShowList: true,
            shouldSetBadge: false,
          }),
        });
        if (paused) return;
        const handle = (
          response: import("expo-notifications").NotificationResponse,
        ) => {
          const result = alertKind.safeParse(
            response.notification.request.content.data?.kind,
          );
          n.clearLastNotificationResponse();
          if (active && result.success) go(result.data);
        };
        const sub = n.addNotificationResponseReceivedListener(handle);
        unsubscribe = () => sub.remove();
        const last = n.getLastNotificationResponse();
        if (last) handle(last);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [paused, go]);
}

export function AlertInbox({
  session,
  go,
  expire,
}: {
  session: PatientSession;
  go: (kind: AlertKind) => void;
  expire: () => void;
}) {
  const [data, setData] =
    useState<Awaited<ReturnType<PatientSession["inbox"]>>>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState("");
  const [status, setStatus] = useState("");
  useEffect(() => {
    let active = true;
    void session
      .inbox()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) {
          if (e instanceof AuthError && e.status === 401) expire();
          else setError(true);
        }
      });
    return () => {
      active = false;
    };
  }, [session, expire]);
  async function update(
    change?: Parameters<PatientSession["inbox"]>[0],
    kind?: AlertKind,
  ) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      setData(await session.inbox(change));
      if (kind) go(kind);
    } catch (e) {
      if (e instanceof AuthError && e.status === 401) expire();
      else setError(true);
    } finally {
      setBusy(false);
    }
  }
  async function daily(clear: boolean) {
    setBusy(true);
    try {
      const identifier = "medicine-daily";
      if (clear) {
        await (
          await import("expo-notifications")
        ).cancelScheduledNotificationAsync(identifier);
        setStatus("Daily reminder cleared.");
        return;
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
        setStatus("Enter a time such as 08:30.");
        return;
      }
      const n = await session.withPrivatePicker(permitNotifications);
      await n.scheduleNotificationAsync({
        identifier,
        content: {
          title: "Daily reminder",
          body: "Review your medicines in HealOS.",
          sound: "default",
          data: { kind: "medicine" },
        },
        trigger: {
          type: n.SchedulableTriggerInputTypes.DAILY,
          hour: Number(time.slice(0, 2)),
          minute: Number(time.slice(3)),
          channelId: "care-v2",
        },
      });
      setStatus("Daily reminder set for " + time + ".");
    } catch {
      setStatus("Check notification permissions and try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollView contentContainerStyle={{ padding: 20, gap: 12 }}>
      <Text style={typography.section}>Notifications</Text>
      {error && (
        <Text accessibilityRole="alert">Couldn’t load updates. Try again.</Text>
      )}
      <Action
        label="Refresh"
        secondary
        busy={busy}
        onPress={() => void update()}
      />
      {data && (
        <>
          <Action
            label={
              data.quiet
                ? "Resume overnight push alerts"
                : "Pause push alerts 10 pm – 7 am IST"
            }
            secondary
            disabled={busy}
            onPress={() => void update({ quiet: !data.quiet })}
          />
          <Action
            label={
              data.offers
                ? "Stop promotional alerts"
                : "Opt in to promotional alerts"
            }
            secondary
            disabled={busy}
            onPress={() => void update({ offers: !data.offers })}
          />
          {data.items.some((i) => !i.read) && (
            <Action
              label="Mark all as read"
              disabled={busy}
              onPress={() => void update({ read: "all" })}
            />
          )}
          {data.items.length === 0 && (
            <Text style={typography.body}>No recent alerts.</Text>
          )}
          {data.items.map((item) => (
            <Pressable
              key={item.id}
              disabled={busy}
              accessibilityRole="button"
              onPress={() => void update({ read: item.id }, item.kind)}
              style={{
                backgroundColor: color.surface,
                padding: 14,
                borderRadius: 16,
              }}
            >
              <Text style={typography.label}>
                {item.read ? "" : "New · "}
                {item.title}
              </Text>
              <Text style={typography.body}>{item.body}</Text>
              {item.discount && item.validUntil && (
                <Text style={typography.label}>
                  ₹{item.discount} off one booking until{" "}
                  {new Date(item.validUntil).toLocaleString()}
                </Text>
              )}
              <Text style={typography.caption}>
                {new Date(item.at).toLocaleString()}
              </Text>
            </Pressable>
          ))}
        </>
      )}
      <View style={{ gap: 10 }}>
        <Text style={typography.section}>Daily medicine reminder</Text>
        <TextInput
          accessibilityLabel="Time in 24-hour format"
          value={time}
          onChangeText={setTime}
          maxLength={5}
          placeholder="HH:mm"
          placeholderTextColor={color.muted}
          style={[
            typography.body,
            { backgroundColor: color.surface, padding: 12 },
          ]}
        />
        <Action
          disabled={busy}
          label="Set daily reminder"
          onPress={() => void daily(false)}
        />
        <Action
          disabled={busy}
          secondary
          label="Clear daily reminder"
          onPress={() => void daily(true)}
        />
        <Text accessibilityLiveRegion="polite">{status}</Text>
      </View>
    </ScrollView>
  );
}
