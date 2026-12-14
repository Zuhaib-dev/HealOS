import { useEffect, useState } from "react";
import { Platform, Text, View, StyleSheet } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Action } from "./Form";
import { color } from "./theme";
import type { PatientSession } from "./session";

const checkoutInProgress = new WeakSet<PatientSession>();
const nativeBuild =
  Platform.OS !== "web" &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

export function InvoiceCheckout({
  session,
  id,
  due,
  refresh,
}: {
  session: PatientSession;
  id: string;
  due: number;
  refresh: () => void;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    if (!nativeBuild) return;
    const controller = new AbortController();
    void session
      .invoiceCheckoutAvailable(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setAvailable(value);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session]);
  if (!available) return null;
  async function pay() {
    if (checkoutInProgress.has(session)) return;
    checkoutInProgress.add(session);
    setBusy(true);
    setUncertain(false);
    try {
      if (uncertain) {
        await session.payInvoice(id, due);
      } else {
        const razorpay = (await import("react-native-razorpay")).default;
        await session.payInvoice(id, due, (details) =>
          razorpay.open({
            ...details,
            name: "HealOS",
            description: "Test invoice payment",
          }),
        );
      }
      refresh();
    } catch {
      setUncertain(true);
    } finally {
      checkoutInProgress.delete(session);
      setBusy(false);
    }
  }
  return (
    <View style={styles.actions}>
      <Text style={styles.copy}>
        Razorpay test mode. Use test payment details.
      </Text>
      <Action
        label={
          uncertain ? "Check previous payment" : "Pay invoice in test mode"
        }
        busy={busy}
        onPress={() => void pay()}
      />
      {uncertain && (
        <Text style={styles.copy} accessibilityLiveRegion="polite">
          Payment could not be confirmed. Check the latest bill before trying
          checkout again.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  actions: { gap: 10 },
  copy: { color: color.muted, fontSize: 14, lineHeight: 20 },
});
