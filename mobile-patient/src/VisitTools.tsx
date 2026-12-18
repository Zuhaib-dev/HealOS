import { calendarEvent } from "./visit-display";
import { useState, useRef, useEffect } from "react";
import { Image, Linking, Platform, StyleSheet, View, Text } from "react-native";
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
  if (process.env.EXPO_PUBLIC_PRIVATE_TEST === "1")
    return (
      <Text style={s.note}>
        Native {purpose} unavailable. Check the local test server settings.
      </Text>
    );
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
export async function clearReminder(all = true) {
  revision++;
  const n = await import("expo-notifications");
  if (!all) return n.cancelScheduledNotificationAsync(reminder);
  await Promise.all([
    n.cancelScheduledNotificationAsync(reminder),
    n.cancelScheduledNotificationAsync("medicine-daily"),
    n.dismissAllNotificationsAsync(),
  ]);
  n.clearLastNotificationResponse();
}
export async function alertChannel() {
  const n = await import("expo-notifications");
  if (Platform.OS === "android")
    await n.setNotificationChannelAsync("care-v2", {
      sound: "default",
      enableVibrate: true,
      lockscreenVisibility: n.AndroidNotificationVisibility.PRIVATE,
      name: "HealOS care alerts",
      importance: n.AndroidImportance.HIGH,
    });
  return n;
}
export async function permitNotifications() {
  const n = await alertChannel();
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
  const [photo, setPhoto] = useState<{ uri: string; type: string }>();
  function selectPhoto() {
    void run(async () => {
      const picker = await import("expo-document-picker");
      const choice = await session.withPrivatePicker(() =>
        picker.getDocumentAsync({
          type: ["image/jpeg", "image/png"],
          copyToCacheDirectory: false,
        }),
      );
      if (choice.canceled || !active.current) return;
      const file = choice.assets[0];
      if (
        !file?.uri.startsWith(
          Platform.OS === "android" ? "content://" : "file://",
        ) ||
        !file.mimeType ||
        !["image/jpeg", "image/png"].includes(file.mimeType) ||
        !file.size ||
        file.size > 3 * 1024 * 1024
      )
        throw Error();
      setReport(undefined);
      setPhoto({ uri: file.uri, type: file.mimeType });
    }, "Choose a JPEG or PNG image under 3 MB.");
  }
  const [report, setReport] = useState<{ id: string; title: string }>();
  const [reports, setReports] = useState<{ id: string; title: string }[]>();
  function chooseReport() {
    if (reports) {
      setReports(undefined);
      return;
    }
    void run(async () => {
      setReports((await session.records("reports")).items);
    }, "Couldn’t load verified reports.");
  }
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(true);
  const working = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const { id } = visit;
  const threadOpen = Boolean(thread);
  const lastRead = thread
    ? [...thread.messages]
        .reverse()
        .find((message) => message.author === "DOCTOR")?.sent
    : undefined;
  useEffect(() => {
    if (!lastRead) return;
    void session.markRead(id, lastRead).catch(() => undefined);
  }, [session, id, lastRead]);
  useEffect(() => {
    if (!threadOpen) return;
    const controller = new AbortController();
    let loading = false;
    const checkMessages = () => {
      if (working.current || loading) return;
      loading = true;
      void session
        .thread(id, undefined, controller.signal)
        .then((next) => {
          if (controller.signal.aborted || working.current) return;
          setThread((current) => {
            if (!current) return current;
            if (
              (next.messages.at(-1)?.sent ?? "") <
              (current.messages.at(-1)?.sent ?? "")
            )
              return current;
            // Keep the send key so a failed callback can be retried without duplication.
            return { ...next, key: current.key };
          });
        })
        .catch((error) => {
          if (controller.signal.aborted || !(error instanceof AuthError))
            return;
          if (error.status === 404) setThread(undefined);
        })
        .finally(() => {
          loading = false;
        });
    };
    const unsubscribe = session.onUpdate(checkMessages);
    const timer = setInterval(checkMessages, 30000);
    return () => {
      controller.abort();
      unsubscribe();
      clearInterval(timer);
    };
  }, [session, id, threadOpen]);
  const [openedAt] = useState(() => Date.now());
  const when = Date.parse(visit.date + "T" + visit.timeSlot + ":00+05:30");
  const upcoming =
    when > openedAt && ["CONFIRMED", "PENDING"].includes(visit.status);
  const canChat = ["CONFIRMED", "IN_PROGRESS"].includes(visit.status);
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
        send && thread
          ? { key: thread.key, text, reportId: report?.id, photo }
          : undefined,
      );
      setThread(next);
      if (send) {
        setText("");
        setReport(undefined);
        setPhoto(undefined);
        setReports(undefined);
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
      {visit.type === "TELECONSULT" &&
        visit.status === "CONFIRMED" &&
        !(
          visit.nativeVideo && process.env.EXPO_PUBLIC_PRIVATE_TEST === "1"
        ) && <PortalAction page="appointments" />}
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
                  {m.photoKey && (
                    <PatientPhoto
                      session={session}
                      id={id}
                      photoKey={m.photoKey}
                    />
                  )}
                  {m.reportId && (
                    <Text style={s.note}>Verified report shared</Text>
                  )}
                </View>
              ))}
              <Action
                secondary
                label={
                  reports ? "Close report picker" : "Attach a verified report"
                }
                disabled={busy}
                onPress={chooseReport}
              />
              {Platform.OS === "android" && (
                <Action
                  secondary
                  label={photo ? "Remove attached photo" : "Attach a photo"}
                  disabled={busy}
                  onPress={photo ? () => setPhoto(undefined) : selectPhoto}
                />
              )}
              {report && (
                <Action
                  secondary
                  label={"Remove attached report · " + report.title}
                  disabled={busy}
                  onPress={() => setReport(undefined)}
                />
              )}
              {reports?.length === 0 && (
                <Text style={s.note}>No verified reports available.</Text>
              )}
              {reports?.map((item) => (
                <Action
                  key={item.id}
                  secondary
                  label={item.title}
                  disabled={busy}
                  onPress={() => {
                    setReport(item);
                    setPhoto(undefined);
                    setReports(undefined);
                  }}
                />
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
                  setReport(undefined);
                  setPhoto(undefined);
                  setReports(undefined);
                }}
              />
            </>
          )}
        </View>
      )}
      {(upcoming || canChat || visit.status === "CANCELLED") && (
        <View style={s.group}>
          {upcoming && visit.status === "CONFIRMED" && (
            <>
              <Action
                secondary
                disabled={busy}
                label="Export calendar event"
                icon="upcoming"
                onPress={() =>
                  void run(async () => {
                    const { File, Paths } = await import("expo-file-system");
                    const share = await import("expo-sharing");
                    if (!(await share.isAvailableAsync()) || !active.current)
                      throw Error();
                    const file = new File(
                      Paths.cache,
                      "healos-export-" + Date.now() + ".ics",
                    );
                    try {
                      file.write(calendarEvent(visit));
                      await session.withPrivatePicker(() =>
                        share.shareAsync(file.uri, {
                          mimeType: "text/calendar",
                          UTI: "com.apple.ical.ics",
                          dialogTitle: "Save appointment to calendar",
                        }),
                      );
                    } finally {
                      if (file.exists) file.delete();
                    }
                  }, "Couldn’t export this event. Check sharing availability.")
                }
              />
              <Text style={s.note}>
                Shares the time as “Appointment”. Calendar copies won’t update
                if your visit changes.
              </Text>
            </>
          )}
          {upcoming && when - openedAt > 3600000 && (
            <>
              <Text style={s.note}>
                With alerts on, confirmed visits get an automatic reminder.
                Otherwise you can set one device reminder. It won’t follow
                schedule changes.
              </Text>
              <Action
                secondary
                label="Remind me 1 hour before"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    const version = revision;
                    const remote = await session.notifications();
                    if (remote.available && remote.enabled) {
                      await clearReminder(false);
                      setStatus(
                        "Automatic reminders are already on for confirmed visits.",
                      );
                      return;
                    }
                    const n = await permitNotifications();
                    if (version !== revision || when - Date.now() <= 3600000)
                      return;
                    await n.scheduleNotificationAsync({
                      identifier: reminder,
                      content: {
                        title: "Upcoming appointment",
                        sound: "default",
                        data: { kind: "reminder" },
                        body: "Your visit starts in about an hour.",
                      },
                      trigger: {
                        type: n.SchedulableTriggerInputTypes.DATE,
                        date: new Date(when - 3600000),
                        channelId: "care-v2",
                      },
                    });
                    if (version !== revision) await clearReminder(false);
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
                await clearReminder(false);
                setStatus("Reminder cleared.");
              }, "Couldn’t clear reminder.")
            }
          />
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

function PatientPhoto({
  session,
  id,
  photoKey,
}: {
  session: PatientSession;
  id: string;
  photoKey: string;
}) {
  const [uri, setUri] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <Action
        secondary
        label={uri ? "Close photo" : "View photo"}
        busy={busy}
        onPress={() => {
          if (uri) {
            setUri(undefined);
            return;
          }
          setBusy(true);
          setFailed(false);
          void session
            .threadPhoto(id, photoKey)
            .then(setUri)
            .catch(() => setFailed(true))
            .finally(() => setBusy(false));
        }}
      />
      {uri && (
        <Image
          accessibilityLabel="Shared photo"
          style={{ width: 200, height: 200 }}
          resizeMode="contain"
          source={{ uri, cache: "reload" }}
        />
      )}
      {failed && (
        <Text accessibilityRole="alert" style={s.note}>
          Photo unavailable.
        </Text>
      )}
    </>
  );
}
