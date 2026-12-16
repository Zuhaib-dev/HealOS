import { Icon } from "./Artwork";
import { Reveal } from "./Motion";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  Text,
  StyleSheet,
  View,
} from "react-native";
import { PatientAlerts } from "./PatientAlerts";
import { Action } from "./Form";
import { feedback } from "./feedback";
import { AuthError, type PatientSession } from "./session";
import { color, layout, typography } from "./theme";
import { clinicDate } from "./visit-display";

type Visits = Awaited<ReturnType<PatientSession["messageVisits"]>>;
export function MessageVisits({
  session,
  expire,
  open,
}: {
  session: PatientSession;
  expire: () => void;
  open: (id: string) => void;
}) {
  const [visits, setVisits] = useState<Visits>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => session.onUpdate(() => setAttempt((n) => n + 1)), [session]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void session
      .messageVisits(signal)
      .then((items) => {
        if (!signal.aborted) setVisits(items);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof AuthError && [401, 403].includes(error.status))
          expire();
        else setFailed(true);
      });
    return () => controller.abort();
  }, [session, expire, attempt]);
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Reveal style={styles.bodyLayout}>
        <Text accessibilityRole="header" style={styles.title}>
          Messages
        </Text>
        <Text style={styles.body}>
          Select an active visit to open your conversation.
        </Text>
        <PatientAlerts session={session} />

        {failed ? (
          <Text accessibilityRole="alert" style={styles.body}>
            Couldn’t load visits.
          </Text>
        ) : !visits ? (
          <ActivityIndicator accessibilityLabel="Loading visits" />
        ) : visits.length === 0 ? (
          <Text style={styles.body}>No visits available for messaging.</Text>
        ) : (
          visits.map((visit) => (
            <View key={visit.id} style={styles.card}>
              <View style={styles.row}>
                <View style={styles.iconBox}>
                  <Icon name="doctor" size={22} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.name}>{visit.doctor}</Text>
                  {visit.unread && <Text style={styles.unread}>New reply</Text>}
                </View>
              </View>
              <Text style={styles.body}>
                {visit.department} · {clinicDate(visit.date)}
              </Text>
              <Action
                label="Open visit"
                icon="forward"
                secondary
                onPress={() => {
                  void feedback("select");
                  open(visit.id);
                }}
              />
            </View>
          ))
        )}
        <Action
          label="Refresh visits"
          secondary
          disabled={!visits && !failed}
          onPress={() => {
            setVisits(undefined);
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        />
      </Reveal>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { padding: layout.gutter },
  bodyLayout: { gap: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  iconBox: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.pale,
  },
  unread: { color: color.accent, fontSize: 13, fontFamily: "DMSans_700Bold" },
  title: typography.title,
  name: { fontSize: 18, fontFamily: "DMSans_600SemiBold", color: color.ink },
  body: { fontSize: 15, lineHeight: 22, color: color.muted },
  card: {
    backgroundColor: color.surface,
    borderRadius: layout.radius,
    borderWidth: 1,
    borderColor: color.line,
    padding: 16,
    gap: 8,
  },
});
