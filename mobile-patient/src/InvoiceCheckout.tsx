import { useEffect, useState } from "react";
import { Platform, Text, View, StyleSheet } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { feedback } from "./feedback";
import { Action } from "./Form";
import { color } from "./theme";
import type { PatientSession } from "./session";

const checkoutInProgress = new WeakSet<PatientSession>();
export const canUseNativeCheckout =
  Platform.OS !== "web" &&
  Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

export function InvoiceCheckout({
  session,
  id,
  due,
  refresh,
  advance = false,
}: {
  session: PatientSession;
  id: string;
  due: number;
  refresh: () => void;
  advance?: boolean;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    if (!canUseNativeCheckout) return;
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
      const pay = advance
        ? session.payAdvance.bind(session)
        : session.payInvoice.bind(session);
      if (uncertain) {
        const applied = await pay(id, due);
        if (!applied && advance) return;
      } else {
        const razorpay = (await import("react-native-razorpay")).default;
        const applied = await pay(id, due, (details) =>
          razorpay.open({
            ...details,
            name: "HealOS",
            description: advance
              ? "Test booking advance"
              : "Test invoice payment",
          }),
        );
        if (applied) void feedback("success", true);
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
          uncertain
            ? "Check previous payment"
            : advance
              ? "Pay booking advance in test mode"
              : "Pay invoice in test mode"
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
