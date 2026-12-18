import { useEffect, useRef, useState } from "react";
import { Alert, Text, View, StyleSheet, Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import type { LibraryDetail } from "@healos/shared";
import { Action, Field } from "./Form";
import { AuthError, type PatientSession } from "./session";
import { feedback } from "./feedback";
import { color, typography } from "./theme";
import { clinicDate } from "./visit-display";

type Props = { session: PatientSession };
// A crash while Android owns the share sheet can skip the normal finally block.
export function clearInterruptedExports() {
  try {
    for (const entry of Paths.cache.list()) {
      if (
        entry instanceof File &&
        /^healos-export-\d+\.(pdf|png|jpeg|ics)$/.test(entry.name)
      )
        entry.delete();
    }
  } catch {
    /* The OS may have purged the cache already. */
  }
}
const types = ["image/jpeg", "image/png", "application/pdf"];
export function Upload({
  session,
  open,
}: { open: (id: string) => void } & Props) {
  const [picked, choose] = useState<{
    uri: string;
    type: string;
    size: number;
  }>();
  const [title, setTitle] = useState("");
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function select() {
    setBusy(true);
    fail("");
    try {
      const picker = await import("expo-document-picker");
      const choice = await session.withPrivatePicker(() =>
        picker.getDocumentAsync({
          copyToCacheDirectory: false,
          type: types,
          multiple: false,
        }),
      );
      if (choice.canceled) return;
      const file = choice.assets[0];
      if (
        !file ||
        !file.uri.startsWith(
          Platform.OS === "android" ? "content://" : "file://",
        ) ||
        !file.mimeType ||
        !types.includes(file.mimeType) ||
        !file.size ||
        file.size > 5242880
      ) {
        fail("Choose a PDF, JPEG or PNG up to 5 MB.");
        return;
      }
      choose({ uri: file.uri, type: file.mimeType, size: file.size });
    } catch {
      fail("Couldn’t open the document picker. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function send() {
    if (!picked || busy) return;
    setBusy(true);
    fail("");
    try {
      const id = await session.upload(title, {
        uri: picked.uri,
        type: picked.type,
      });
      if (alive.current) {
        void feedback("success", true);
        open(id);
      }
    } catch (e) {
      fail(
        e instanceof AuthError && [400, 413, 422].includes(e.status)
          ? "Choose a valid photo or an unlocked PDF with up to 50 pages."
          : "Upload unconfirmed. Refresh your records before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.group}>
      {picked ? (
        <>
          <Text style={typography.caption}>
            {picked.type.split("/")[1]?.toUpperCase()} ·{" "}
            {Math.ceil(picked.size / 1024)} KB
          </Text>
          <Field
            label="Report title"
            placeholder="For example, April blood test"
            maxLength={100}
            value={title}
            editable={!busy}
            onChangeText={setTitle}
          />
          <Action
            label="Upload to my records"
            icon="upload"
            busy={busy}
            disabled={title.trim().length < 2}
            onPress={() => void send()}
          />
          <Action
            secondary
            label="Cancel"
            disabled={busy}
            onPress={() => {
              choose(undefined);
              setTitle("");
              fail("");
            }}
          />
        </>
      ) : (
        <Action
          icon="upload"
          label="Add a report"
          busy={busy}
          onPress={() => void select()}
        />
      )}
      {error && (
        <Text style={s.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
    </View>
  );
}

export function Original({ id, session }: { id: string } & Props) {
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function save() {
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    fail(false);
    let file: File | undefined;
    try {
      const share = await import("expo-sharing");
      if (!(await share.isAvailableAsync())) throw Error();
      const original = await session.original(id, controller.signal);
      if (controller.signal.aborted) return;
      file = new File(
        Paths.cache,
        "healos-export-" + Date.now() + "." + original.mime.split("/")[1],
      );
      file.write(original.data, { encoding: "base64" });
      const uri = file.uri;
      await session.withPrivatePicker(() =>
        share.shareAsync(uri, {
          mimeType: original.mime,
          dialogTitle: "Save or share report",
        }),
      );
    } catch {
      fail(true);
    } finally {
      try {
        if (file?.exists) file.delete();
      } catch {
        fail(true);
      }
      setBusy(false);
    }
  }
  return (
    <View style={s.group}>
      <Action
        icon="download"
        label="Save or share report"
        busy={busy}
        onPress={() =>
          Alert.alert(
            "Export this private report?",
            "The app or folder you select will receive a copy of your health information.",
            [
              { text: "Cancel", style: "cancel" },
              { text: "Continue", onPress: () => void save() },
            ],
          )
        }
      />
      {failed && (
        <Text accessibilityRole="alert" style={s.error}>
          Couldn’t export the report. Try again.
        </Text>
      )}
    </View>
  );
}

const escapeText = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function PrintDocument({
  record,
  session,
}: {
  record: Extract<LibraryDetail, { kind: "bills" | "consultations" }>;
} & Props) {
  const [error, fail] = useState(false);
  const [busy, setBusy] = useState(false);
  async function print() {
    setBusy(true);
    fail(false);
    try {
      const printer = await import("expo-print");
      const row = (label: string, amount: number) =>
        "<tr><td>" +
        escapeText(label) +
        "</td><td>INR " +
        (amount / 100).toFixed(2) +
        "</td></tr>";
      const lines = (values: (string | null | undefined)[]) =>
        values
          .filter(Boolean)
          .map((v) => escapeText(v!))
          .join(" · ");
      const html =
        record.kind === "consultations"
          ? "<!doctype html><html><head><meta charset='utf-8'><style>body{font:16px sans-serif;padding:32px;white-space:pre-wrap}p{break-inside:avoid}</style></head><body><h1>HealOS · Consultation</h1>" +
            lines([clinicDate(record.date), record.clinician, record.id]) +
            [
              ["Reason for visit", record.chiefComplaint],
              ["Diagnosis", record.diagnosis],
              ["Advice", record.advice],
              [
                "Follow-up",
                record.followUp ? clinicDate(record.followUp) : null,
              ],
            ]
              .map(([k, v]) =>
                v ? "<h3>" + k + "</h3><p>" + escapeText(v) + "</p>" : "",
              )
              .join("") +
            (record.tests?.length
              ? "<h3>Tests ordered</h3>" +
                record.tests
                  .map((t) => "<p>" + lines([t.name, t.type, t.notes]) + "</p>")
                  .join("")
              : "") +
            (record.medicines?.length
              ? "<h3>Prescription</h3>" +
                record.medicines
                  .map(
                    (m) =>
                      "<p>" +
                      lines([
                        m.name,
                        m.dosage,
                        m.route,
                        m.frequency,
                        m.duration,
                        m.instructions,
                      ]) +
                      "</p>",
                  )
                  .join("")
              : "") +
            "</body></html>"
          : "<!doctype html><html><head><meta charset='utf-8'><style>body{font:16px sans-serif;padding:32px}table{width:100%}td{padding:10px;border-bottom:1px solid}td+td{text-align:right}</style></head><body><h1>HealOS · Invoice</h1><p>" +
            record.id +
            " · " +
            clinicDate(record.date) +
            " · " +
            record.status +
            "</p><table>" +
            record.items
              .map((item) => row(item.description, item.amount))
              .join("") +
            row("Total", record.total) +
            row("Insurance", record.insurance) +
            row("Paid", record.paid) +
            row("Balance due", record.due) +
            "</table></body></html>";
      await session.withPrivatePicker(() => printer.printAsync({ html }));
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View>
      <Action
        secondary
        label={
          record.kind === "bills"
            ? "Print or save invoice"
            : "Print or save visit summary"
        }
        icon="print"
        busy={busy}
        onPress={() => void print()}
      />
      {error && <Text style={s.error}>Print cancelled or unavailable.</Text>}
    </View>
  );
}
const s = StyleSheet.create({
  group: { gap: 10 },
  error: { ...typography.body, color: color.danger },
});
