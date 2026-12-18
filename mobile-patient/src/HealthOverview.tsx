import Svg, { Circle, Polyline } from "react-native-svg";
import { useState, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Pressable,
} from "react-native";
import type { Overview, AIQuestion } from "@healos/shared";
import { Icon } from "./Artwork";
import { Action, Field } from "./Form";
import { Reveal } from "./Motion";
import { color, layout, typography } from "./theme";
import { AuthError, type PatientSession } from "./session";
import { clinicDate } from "./visit-display";

export function Assistant({
  session,
  input,
  apply,
}: {
  session: PatientSession;
  input: AIQuestion;
  apply?: (draft: string) => void;
}) {
  const [answer, setAnswer] = useState("");
  const [lastQuestion, remember] = useState("");
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const report = input.kind === "report";
  const bio = input.kind === "bio";
  const source = report
    ? answer
      ? "this report, the last exchange and your new question"
      : "this report and your question"
    : bio
      ? "the bio text you entered"
      : "your latest ten recorded measurements";
  const label = bio
    ? "Draft my bio"
    : report
      ? "Explain my results"
      : "Summarize my vitals";
  async function send() {
    setBusy(true);
    setFailed("");
    try {
      const reply = await session.ask(
        input.kind === "report" && question.trim()
          ? {
              ...input,
              question: question.trim(),
              ...(answer
                ? {
                    previous: {
                      question: lastQuestion,
                      reply: answer.slice(0, 4000),
                    },
                  }
                : {}),
            }
          : input,
      );
      remember(question.trim());
      setAnswer(reply);
      setQuestion("");
    } catch (e) {
      setFailed(
        e instanceof AuthError && e.status === 429
          ? "Please wait before asking again."
          : "AI is unavailable for this request. Try again later.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.assistant}>
      {answer ? (
        <Reveal style={s.gap}>
          {report && !!lastQuestion && (
            <Text style={typography.label}>{lastQuestion}</Text>
          )}
          <Text style={typography.eyebrow}>
            {bio ? "AI DRAFT" : "AI EXPLANATION"}
          </Text>
          <Text style={typography.body}>{answer}</Text>
          {apply ? (
            <Action
              label="Use this draft"
              onPress={() => {
                apply(answer);
                setAnswer("");
              }}
            />
          ) : (
            <Text style={typography.caption}>
              AI can make mistakes. Review these details with your clinician.
            </Text>
          )}
          <Action
            label={report ? "Clear exchange" : "Dismiss"}
            disabled={busy}
            secondary
            onPress={() => setAnswer("")}
          />
        </Reveal>
      ) : null}
      {report && (
        <Field
          label={answer ? "Ask a follow-up" : "Ask about this report"}
          placeholder="Optional question"
          value={question}
          editable={!busy}
          maxLength={500}
          onChangeText={setQuestion}
        />
      )}
      {!!failed && (
        <Text accessibilityRole="alert" style={s.error}>
          {failed}
        </Text>
      )}
      <Action
        icon="ai"
        secondary
        label={question.trim() ? "Ask about these results" : label}
        disabled={
          (report && !!answer && !question.trim()) ||
          (input.kind === "bio" && input.keywords.trim().length < 2)
        }
        busy={busy}
        onPress={() =>
          Alert.alert(
            "Use Gemini AI?",
            "HealOS will send " +
              source +
              " to Google Gemini for this request. This may include personal health information.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Send once", onPress: () => void send() },
            ],
          )
        }
      />
    </View>
  );
}

export function useOverview(
  session: PatientSession,
  expire: () => void,
  enabled = true,
) {
  const [data, setData] = useState<Overview>();
  const [failed, setFailed] = useState(false);
  const [attempt, again] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    void session
      .overview(signal)
      .then((value) => {
        if (!signal.aborted) {
          setFailed(false);
          setData(value);
        }
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof AuthError && error.status === 401) expire();
        else setFailed(true);
      });
    const off = session.onUpdate(() => again((n) => n + 1));
    return () => {
      controller.abort();
      off();
    };
  }, [session, expire, enabled, attempt]);
  return { data, failed, reload: () => again((n) => n + 1) };
}

export function HealthSummary({
  data,
  open,
}: {
  data: Overview;
  open: () => void;
}) {
  const latest = data.vitals[0];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={open}
      style={({ pressed }) => [s.summary, pressed && { opacity: 0.75 }]}
    >
      <View style={s.row}>
        <Icon name="vitals" />
        <View style={s.fill}>
          <Text style={typography.eyebrow}>YOUR HEALTH</Text>
          <Text style={typography.section}>Latest readings</Text>
        </View>
        <Icon name="arrow" />
      </View>
      {latest ? (
        <>
          <Text style={typography.caption}>
            {new Date(latest.createdAt).toLocaleDateString("en-IN", {
              dateStyle: "medium",
              timeZone: "Asia/Kolkata",
            })}
          </Text>
          <Measurements value={latest} compact />
        </>
      ) : (
        <Text style={typography.caption}>
          Your clinic measurements will appear here.
        </Text>
      )}
      {data.tests.length > 0 && (
        <Text style={typography.label}>
          {data.tests.length} pending{" "}
          {data.tests.length === 1 ? "test" : "tests"}
        </Text>
      )}
      {data.followUps[0] && (
        <Text style={typography.body}>
          Follow-up · {clinicDate(data.followUps[0].date)}
        </Text>
      )}
    </Pressable>
  );
}
function PulseTrend({ readings }: { readings: Overview["vitals"] }) {
  const points = readings
    .flatMap((r) =>
      typeof r.heartRate === "number"
        ? [
            {
              pulse: r.heartRate,
              date: new Date(r.createdAt).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
                timeZone: "Asia/Kolkata",
              }),
            },
          ]
        : [],
    )
    .reverse();
  if (points.length < 2) return null;
  const rates = points.map((p) => p.pulse);
  const min = Math.min(...rates) - 5,
    max = Math.max(...rates) + 5;
  const coords = rates.map((v, i) => ({
    x: 6 + (288 * i) / (rates.length - 1),
    y: 6 + (68 * (max - v)) / (max - min),
  }));
  return (
    <View style={[s.summary, { backgroundColor: color.pale }]}>
      <Text style={typography.eyebrow}>
        PULSE · LAST {rates.length} READINGS
      </Text>
      <Text style={typography.amount}>{rates.at(-1)} bpm</Text>
      <Svg
        width="100%"
        height={86}
        viewBox="0 0 300 80"
        accessible
        accessibilityLabel={points
          .map((p) => p.date + " " + p.pulse + " bpm")
          .join(", ")}
      >
        <Polyline
          points={coords.map((p) => p.x + "," + p.y).join(" ")}
          fill="none"
          stroke={color.accent}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
        {coords.map((p, i) => (
          <Circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={3.5}
            fill={color.surface}
            stroke={color.accent}
            strokeWidth={2}
          />
        ))}
      </Svg>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={typography.caption}>{points[0]?.date}</Text>
        <Text style={typography.caption}>{points.at(-1)?.date}</Text>
      </View>
    </View>
  );
}
function Measurements({
  value: v,
  compact = false,
}: {
  value: Overview["vitals"][number];
  compact?: boolean;
}) {
  const rows = [
    ["Blood pressure", v.bloodPressure, "mmHg"],
    ["Pulse", v.heartRate, "bpm"],
    ["Oxygen", v.spo2, "%"],
    ["Temperature", v.temperature, "°C"],
    ["Weight", v.weight, "kg"],
    ["Height", v.height, "cm"],
    ["Breathing", v.respiratoryRate, "/min"],
  ].filter(([, value]) => value != null && value !== "");
  return (
    <View style={s.metrics}>
      {rows.slice(0, compact ? 3 : rows.length).map(([label, value, unit]) => (
        <View style={s.metric} key={label}>
          <Text style={typography.caption}>{label}</Text>
          <Text style={s.number}>
            {value} <Text style={typography.caption}>{unit}</Text>
          </Text>
        </View>
      ))}
    </View>
  );
}

export function Health({
  session,
  expire,
  results,
}: {
  session: PatientSession;
  expire: () => void;
  results: () => void;
}) {
  const { data, failed, reload } = useOverview(session, expire);
  return (
    <ScrollView
      contentContainerStyle={s.page}
      refreshControl={<RefreshControl refreshing={false} onRefresh={reload} />}
    >
      <Text style={typography.eyebrow}>YOUR HEALTH</Text>
      <Text style={typography.title}>Health overview</Text>
      {failed ? (
        <Action label="Retry loading measurements" onPress={reload} />
      ) : !data ? (
        <ActivityIndicator />
      ) : null}
      {data && (
        <>
          <PulseTrend readings={data.vitals} />
          {data.followUps.map((item, index) => (
            <View key={index} style={s.summary}>
              <Text style={typography.eyebrow}>FOLLOW-UP RECOMMENDED</Text>
              <Text style={typography.section}>{clinicDate(item.date)}</Text>
              <Text style={typography.body}>
                {item.doctor} · Check Visits for confirmed bookings.
              </Text>
            </View>
          ))}
          <View style={s.row}>
            <Icon name="lab" />
            <Text style={[typography.section, s.fill]}>Tests</Text>
            <Action label="See results" secondary onPress={results} />
          </View>
          {data.tests.length === 0 && (
            <Text style={typography.caption}>No tests in progress.</Text>
          )}
          {data.tests.map((item) => (
            <View key={item.id} style={s.summary}>
              <Text style={typography.label}>{item.title}</Text>
              <Text style={typography.caption}>
                {clinicDate(item.date)} ·{" "}
                {item.status === "PENDING" ? "Pending" : "In progress"}
              </Text>
            </View>
          ))}
          <Text style={typography.section}>Recent vitals</Text>
          {!data.vitals.length ? (
            <Text style={typography.caption}>
              No measurements recorded yet.
            </Text>
          ) : (
            <Assistant
              session={session}
              input={{ kind: "vitals", consent: true }}
            />
          )}
          {data.vitals.map((value, index) => (
            <View style={s.summary} key={index}>
              <Text style={typography.label}>
                {new Date(value.createdAt).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST
              </Text>
              <Measurements value={value} />
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: "row", gap: 10, alignItems: "center" },
  gap: { gap: 10 },
  page: { padding: layout.gutter, gap: 16, paddingBottom: 48 },
  assistant: {
    padding: 14,
    borderRadius: 18,
    backgroundColor: color.pale,
    gap: 10,
  },
  error: { ...typography.body, color: color.danger },
  summary: {
    gap: 10,
    padding: 18,
    backgroundColor: color.surface,
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: color.line,
    marginBottom: 10,
  },
  metrics: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  metric: { flexGrow: 1, minWidth: 98 },
  number: { ...typography.section, fontVariant: ["tabular-nums"] },
});
