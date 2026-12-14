import { useState, useRef, useEffect } from "react";
import { Linking, Platform, StyleSheet, View, Text } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import type {
  ChangeResponse,
  ChangeInput,
  VisitThread,
  VisitDetail,
} from "@healos/shared";
import { apiOrigin, AuthError, type PatientSession } from "./session";
import { Action, Field } from "./Form";
import { color } from "./theme";
import { feedback } from "./feedback";

const portalPages = {
  book: {
    label: "Book video or pay online",
    instruction: "visit and amount before booking.",
    purpose: "video booking or online checkout",
  },
  billing: {
    label: "Pay in web portal",
    instruction: "amount before paying.",
    purpose: "online payment",
  },
  appointments: {
    label: "Join video in web portal",
    instruction: "appointment before joining.",
    purpose: "your video visit",
  },
};
export function PortalAction({ page }: { page: keyof typeof portalPages }) {
  const { label, instruction, purpose } = portalPages[page];
  const [failed, fail] = useState(false);
  const origin = apiOrigin(process.env.EXPO_PUBLIC_PORTAL_ORIGIN, false);
  if (!origin)
    return (
      <Text style={s.note}>Open the HealOS web portal for {purpose}.</Text>
    );
  return (
    <View style={s.group}>
      <Text style={s.note}>
        Opens {new URL(origin).hostname}. Check the signed-in patient and{" "}
        {instruction}
      </Text>
      <Action
        secondary
        label={label}
        onPress={() => {
          fail(false);
          void Linking.openURL(origin + "/patient/" + page).catch(() =>
            fail(true),
          );
        }}
      />
      {failed && <Text style={s.error}>Couldn’t open the browser.</Text>}
    </View>
  );
}
const reminder = "healos-visit-reminder";
let revision = 0;
export async function clearReminder() {
  revision++;
  const n = await import("expo-notifications");
  await n.cancelScheduledNotificationAsync(reminder);
}
async function permit() {
  const n = await import("expo-notifications");
  if (Platform.OS === "android")
    await n.setNotificationChannelAsync("updates", {
      name: "Updates",
      importance: n.AndroidImportance.DEFAULT,
    });
  if (!(await n.requestPermissionsAsync()).granted) throw Error();
  return n;
}
type Props = {
  visit: VisitDetail;
  session: PatientSession;
  expire: () => void;
  refresh: () => void;
  joinCall: () => void;
};
export function VisitTools({
  visit,
  session,
  expire,
  refresh,
  joinCall,
}: Props) {
  const [thread, setThread] = useState<VisitThread>();
  const [changes, setChanges] = useState<ChangeResponse>();
  const [date, setDate] = useState("");
  const [text, setText] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [alerts, setAlerts] = useState<boolean>();
  const active = useRef(true);
  const working = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const { id } = visit;
  const [openedAt] = useState(() => Date.now());
  const when = Date.parse(visit.date + "T" + visit.timeSlot + ":00+05:30");
  const upcoming =
    when > openedAt && ["CONFIRMED", "PENDING"].includes(visit.status);
  const canChat = ["CONFIRMED", "IN_PROGRESS"].includes(visit.status);
  const projectId = Constants.easConfig?.projectId;
  async function run(job: () => Promise<void>, failure: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      await job();
    } catch (e) {
      if (!active.current) return;
      if (e instanceof AuthError && e.status === 404) {
        setThread(undefined);
        setText("");
        setChanges(undefined);
      }
      if (e instanceof AuthError && [401, 403].includes(e.status)) expire();
      else setError(failure);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  function change(input?: ChangeInput) {
    void run(async () => {
      if (!input) refresh();
      const next = await session.change(id, input);
      setChanges(next);
      if (input) {
        refresh();
        setDate("");
        void feedback("success");
        setStatus(
          input.action === "WITHDRAW"
            ? "Request withdrawn."
            : "Sent to reception. Your visit stays booked until approval.",
        );
      }
    }, "Check the date or refresh the visit. If unavailable, please contact reception.");
  }
  function messages(send = false) {
    void run(async () => {
      const next = await session.thread(
        id,
        send && thread ? { key: thread.key, text } : undefined,
      );
      setThread(next);
      if (send) {
        setText("");
        void feedback("success");
      }
    }, "Couldn’t confirm messages. Refresh and check the latest messages before retrying.");
  }
  const request = changes?.request;
  return (
    <View style={s.stack}>
      {visit.nativeVideo &&
        Platform.OS !== "web" &&
        Constants.executionEnvironment !== ExecutionEnvironment.StoreClient && (
          <Action label="Join video visit" onPress={joinCall} />
        )}
      {visit.type === "TELECONSULT" && visit.status === "CONFIRMED" && (
        <PortalAction page="appointments" />
      )}
      {upcoming && visit.type === "IN_PERSON" && visit.canRequestChange && (
        <View style={s.group}>
          <Action
            secondary
            label={
              changes
                ? "Refresh visit"
                : visit.changeState
                  ? "Review request"
                  : "Change or cancel visit"
            }
            disabled={busy}
            onPress={() => change()}
          />
          {changes && (
            <>
              {request && (
                <Text style={s.note}>
                  {request.date ? "Move to " + request.date : "Cancellation"} ·{" "}
                  {request.state === "WAITING"
                    ? "Awaiting reception approval. Your existing booking remains valid."
                    : "Declined. Contact reception for help."}
                </Text>
              )}
              {request?.state === "WAITING" ? (
                <Action
                  secondary
                  label="Withdraw request"
                  disabled={busy}
                  onPress={() =>
                    change({ action: "WITHDRAW", key: request.key })
                  }
                />
              ) : (
                <>
                  <Text style={s.note}>
                    Choose a future day at the same clinic time. Reception must
                    approve changes. Update any device reminder after approval.
                  </Text>
                  <Field
                    label="New date · YYYY-MM-DD"
                    placeholder="YYYY-MM-DD"
                    value={date}
                    onChangeText={setDate}
                    maxLength={10}
                  />
                  <Action
                    label="Request new date"
                    disabled={
                      busy ||
                      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
                      date === visit.date
                    }
                    onPress={() => change({ action: "MOVE", date })}
                  />
                  <Action
                    secondary
                    label="Request cancellation"
                    disabled={busy}
                    onPress={() => change({ action: "CANCEL" })}
                  />
                </>
              )}
            </>
          )}
        </View>
      )}
      {canChat && (
        <View style={s.group}>
          <Action
            secondary
            label={thread ? "Refresh messages" : "Message your doctor"}
            disabled={busy}
            onPress={() => messages()}
          />
          {thread && (
            <>
              <Text style={s.note}>
                Only the latest 30 messages are shown. Replies may take time.
                For emergencies, call local emergency services.
              </Text>
              {thread.messages.map((m, i) => (
                <View
                  key={i}
                  style={[s.bubble, m.author === "PATIENT" && s.mine]}
                >
                  <Text style={s.note}>
                    {m.author === "PATIENT" ? "You" : "Doctor"} ·{" "}
                    {new Date(m.sent).toLocaleString()}
                  </Text>
                  <Text style={s.body}>{m.text}</Text>
                </View>
              ))}
              <Field
                label="Message"
                value={text}
                editable={!busy}
                multiline
                maxLength={1000}
                autoComplete="off"
                onChangeText={setText}
              />
              <Action
                label="Send message"
                disabled={busy || !text.trim()}
                onPress={() => messages(true)}
              />
              <Action
                secondary
                label="Close messages"
                disabled={busy}
                onPress={() => {
                  setThread(undefined);
                  setText("");
                }}
              />
            </>
          )}
        </View>
      )}
      {(upcoming || canChat || visit.status === "CANCELLED") && (
        <View style={s.group}>
          {upcoming && when - openedAt > 3600000 && (
            <>
              <Text style={s.note}>
                Set one private reminder on this device. It replaces any earlier
                reminder and won’t follow schedule changes automatically.
              </Text>
              <Action
                secondary
                label="Remind me 1 hour before"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    const version = revision;
                    const n = await permit();
                    if (version !== revision || when - Date.now() <= 3600000)
                      return;
                    await n.scheduleNotificationAsync({
                      identifier: reminder,
                      content: { body: "Open HealOS to check your schedule." },
                      trigger: {
                        type: n.SchedulableTriggerInputTypes.DATE,
                        date: new Date(when - 3600000),
                        channelId: "updates",
                      },
                    });
                    if (version !== revision) await clearReminder();
                    else {
                      setStatus("Reminder scheduled.");
                      void feedback("success");
                    }
                  }, "Couldn’t set a reminder. Check notification permissions.")
                }
              />
            </>
          )}
          <Action
            secondary
            label="Clear device reminder"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await clearReminder();
                setStatus("Reminder cleared.");
              }, "Couldn’t clear reminder.")
            }
          />
          {projectId &&
            Constants.executionEnvironment !==
              ExecutionEnvironment.StoreClient && (
              <>
                <Text style={s.note}>
                  Reply alerts use Expo push delivery. Alerts contain no message
                  text.
                </Text>
                <Action
                  secondary
                  disabled={busy}
                  label={
                    alerts === undefined
                      ? "Check reply alerts"
                      : alerts
                        ? "Disable reply alerts"
                        : "Enable reply alerts"
                  }
                  onPress={() =>
                    void run(async () => {
                      let token: string | null | undefined;
                      if (alerts === true) token = null;
                      if (alerts === false) {
                        const n = await permit();
                        token = (await n.getExpoPushTokenAsync({ projectId }))
                          .data;
                      }
                      if (!active.current) return;
                      const result = await session.notifications(token);
                      if (!result.available && !result.enabled) throw Error();
                      setAlerts(result.enabled);
                    }, "Alerts unavailable. Check permissions and clinic support.")
                  }
                />
              </>
            )}
        </View>
      )}
      {!!status && (
        <Text accessibilityLiveRegion="polite" style={s.note}>
          {status}
        </Text>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  stack: { gap: 12, marginTop: 12 },
  group: {
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: color.surface,
  },
  bubble: {
    alignSelf: "flex-start",
    maxWidth: "94%",
    borderRadius: 12,
    backgroundColor: color.paper,
    padding: 12,
    gap: 6,
  },
  mine: { alignSelf: "flex-end", backgroundColor: color.mint },
  note: { fontSize: 14, lineHeight: 21, color: color.muted },
  body: { fontSize: 16, lineHeight: 22, color: color.ink },
  error: { color: color.danger, fontSize: 15 },
});
