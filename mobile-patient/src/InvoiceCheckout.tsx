import { useEffect, useState } from "react";
import { Platform, Text, View, StyleSheet } from "react-native";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { feedback } from "./feedback";
import { Action } from "./Form";
import { PortalAction } from "./VisitTools";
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
  const [mode, setMode] = useState<"sandbox" | "live" | null | undefined>(
    canUseNativeCheckout ? undefined : null,
  );
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    if (!canUseNativeCheckout) {
      return;
    }
    const controller = new AbortController();
    void session
      .checkoutMode(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setMode(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMode(null);
      });
    return () => controller.abort();
  }, [session]);
  if (mode === undefined)
    return <Text style={styles.copy}>Checking payment options…</Text>;
  if (!mode)
    return advance ? (
      <Text style={styles.copy}>
        Checkout unavailable. Check the booking again before paying.
      </Text>
    ) : (
      <PortalAction page="billing" />
    );
  const test = mode === "sandbox";
  async function pay(checkOnly = false) {
    if (checkoutInProgress.has(session)) return;
    checkoutInProgress.add(session);
    setBusy(true);
    setChecked(false);
    try {
      const pay = advance
        ? session.payAdvance.bind(session)
        : session.payInvoice.bind(session);
      if (checkOnly) {
        const applied = await pay(id, due);
        if (!applied) {
          setChecked(true);
          setUncertain(false);
          return;
        }
      } else {
        const razorpay = (await import("react-native-razorpay")).default;
        const applied = await pay(id, due, (details) => {
          if (details.key.startsWith("rzp_test_") !== test) throw Error();
          return razorpay.open({
            ...details,
            name: "HealOS",
            description: advance ? "Booking advance" : "Invoice payment",
          });
        });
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
      {test && (
        <Text style={styles.copy}>
          Razorpay test mode. Use test payment details.
        </Text>
      )}
      <Action
        label={
          uncertain
            ? "Check previous payment"
            : (test ? "Test payment · " : "Pay ") +
              "₹" +
              (due / 100).toFixed(2) +
              (advance ? " advance" : " with Razorpay")
        }
        busy={busy}
        onPress={() => void pay(uncertain)}
      />
      {!uncertain && (
        <Action
          secondary
          disabled={busy}
          label="Already paid? Check status"
          onPress={() => void pay(true)}
        />
      )}
      {checked && (
        <Text style={styles.copy} accessibilityLiveRegion="polite">
          No completed payment found. If money was debited, contact billing
          before paying again.
        </Text>
      )}
      {uncertain && (
        <Text style={styles.copy} accessibilityLiveRegion="polite">
          Payment is unconfirmed. Check its status before trying again. If money
          was debited, contact billing.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  actions: { gap: 10 },
  copy: { color: color.muted, fontSize: 14, lineHeight: 20 },
});
