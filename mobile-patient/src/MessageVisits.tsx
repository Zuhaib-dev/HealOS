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
import { color } from "./theme";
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
            <Text style={styles.name}>{visit.doctor}</Text>
            {visit.unread && <Text style={styles.body}>New reply</Text>}
            <Text style={styles.body}>
              {visit.department} · {clinicDate(visit.date)}
            </Text>
            <Action
              label="Open visit"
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
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { padding: 20, gap: 14 },
  title: { fontSize: 26, fontWeight: "700", color: color.ink },
  name: { fontSize: 18, fontWeight: "600", color: color.ink },
  body: { fontSize: 15, lineHeight: 22, color: color.muted },
  card: {
    backgroundColor: color.surface,
    borderRadius: 16,
    padding: 16,
    gap: 8,
  },
});
