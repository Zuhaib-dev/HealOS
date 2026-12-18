import { Assistant } from "./HealthOverview";
import { Upload, Original, PrintDocument } from "./Documents";
import { Reveal } from "./Motion";
import { Icon, RecordFolder } from "./Artwork";
import { feedback } from "./feedback";
import { color, patientLayout, layout, typography } from "./theme";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  useWindowDimensions,
  FlatList,
  Image,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  libraryKind,
  type LibraryKind,
  type LibraryDetail,
} from "@healos/shared";
import { InvoiceCheckout } from "./InvoiceCheckout";

import { AuthError, type PatientSession } from "./session";
import { clinicDate } from "./visit-display";
import { Action, Field as Input } from "./Form";

const labels = {
  consultations: "Visit notes",
  medications: "Medicines",
  reports: "Results",
  bills: "Bills",
};
const hints = {
  consultations: "Notes and prescriptions from completed consultations.",
  medications:
    "Prescription history only. Past prescriptions may no longer apply. Confirm current medicines with your clinician.",
  reports: "Released results and documents you’ve added.",
  bills: "Open an invoice to review charges, payments and the balance due.",
};
const rupees = (amount: number) => "₹" + (amount / 100).toFixed(2);
type Props = {
  kind: LibraryKind;
  setKind: (k: LibraryKind) => void;
  id?: string;
  open: (id: string) => void;
  session: PatientSession;
  expire: () => void;
};
type Page = Awaited<ReturnType<PatientSession["records"]>>;

export function Library(props: Props) {
  return <Category key={props.kind} {...props} />;
}
function Category(props: Props) {
  const [title, filter] = useState("");
  const [pages, setPages] = useState<string[]>([]);
  return (
    <Reader
      {...props}
      key={props.id ?? "page-" + pages.length + title}
      title={title}
      search={(value) => {
        filter(value);
        setPages([]);
      }}
      cursor={pages.at(-1)}
      page={pages.length + 1}
      previous={() => setPages(pages.slice(0, -1))}
      next={(value) => setPages([...pages, value])}
    />
  );
}

function Reader({
  kind,
  id,
  session,
  expire,
  setKind,
  open,
  cursor,
  page,
  previous,
  next,
  title,
  search,
}: Props & {
  title: string;
  search: (value: string) => void;
  cursor?: string;
  page: number;
  previous: () => void;
  next: (c: string) => void;
}) {
  const [term, setTerm] = useState(title);
  const [data, setData] = useState<Page | LibraryDetail>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(
    () =>
      session.onUpdate(() => {
        if (!id && page === 1) retry((n) => n + 1);
      }),
    [session, id, page],
  );
  const refresh = () => {
    setData(undefined);
    setError(false);
    retry((n) => n + 1);
  };
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const request = id
      ? session.record(kind, id, signal)
      : session.records(kind, cursor, signal, title);
    request
      .then((value) => {
        if (!signal.aborted) {
          setError(false);
          setData(value);
        }
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (e instanceof AuthError && [401, 403].includes(e.status)) expire();
        else setError(true);
      });
    return () => controller.abort();
  }, [session, expire, id, kind, cursor, attempt, title]);

  const { width, fontScale } = useWindowDimensions();
  const { stackFilters } = patientLayout(width, fontScale);
  const header = (
    <Reveal style={s.stack} key={id ?? kind}>
      {!id && <Text style={typography.eyebrow}>YOUR HEALTH LIBRARY</Text>}
      <Text style={s.heading} accessibilityRole="header">
        {id ? labels[kind] : "Medical records"}
      </Text>
      {!id && (
        <View style={s.wrap}>
          {libraryKind.options.map((k) => (
            <Pressable
              key={k}
              onPress={() => {
                if (k !== kind) {
                  void feedback("select");
                  setKind(k);
                }
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: k === kind }}
              style={[s.chip, stackFilters && s.full, k === kind && s.selected]}
            >
              <Icon
                name={k}
                size={19}
                tint={k === kind ? color.surface : color.accent}
              />
              <Text style={[s.label, k === kind && s.white]}>{labels[k]}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {data && !("date" in data) && kind === "bills" && data.billing && (
        <View style={s.card}>
          <Text style={typography.eyebrow}>TOTAL OUTSTANDING</Text>
          <Text style={typography.amount}>
            {rupees(data.billing.outstanding)}
          </Text>
          <Text style={typography.caption}>
            {data.billing.dueCount === 1
              ? "1 open invoice"
              : data.billing.dueCount + " open invoices"}
          </Text>
          <View style={s.rule} />
          <View style={s.wrap}>
            <View style={s.metric}>
              <Text style={typography.caption}>Insurance</Text>
              <Text style={typography.label}>
                {rupees(data.billing.insured)}
              </Text>
            </View>
            <View style={s.metric}>
              <Text style={typography.caption}>Paid this year</Text>
              <Text style={typography.label}>
                {rupees(data.billing.paidThisYear)}
              </Text>
            </View>
          </View>
        </View>
      )}
      <Text style={s.note}>{hints[kind]}</Text>
      {!id && kind === "reports" && (
        <>
          <Input
            label="Find a report"
            value={term}
            maxLength={80}
            returnKeyType="search"
            placeholder="Title, test or finding"
            onChangeText={setTerm}
            onSubmitEditing={() => search(term.trim())}
          />
          {term.trim() !== title && (
            <Action
              label="Search reports"
              secondary
              onPress={() => search(term.trim())}
            />
          )}
          {title !== "" && (
            <Action label="Clear search" secondary onPress={() => search("")} />
          )}
          <Upload session={session} open={open} />
        </>
      )}
    </Reveal>
  );
  if (!data)
    return (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.page}
      >
        {header}
        {error ? (
          <View style={s.stack}>
            <Text accessibilityRole="alert" style={s.body}>
              Unable to load this record or page.
            </Text>
            <Action label="Try again" onPress={refresh} />
            {cursor && !id && (
              <Action secondary label="Previous page" onPress={previous} />
            )}
          </View>
        ) : (
          <ActivityIndicator
            accessibilityLabel="Loading records"
            color={color.accent}
          />
        )}
      </ScrollView>
    );
  if ("date" in data)
    return (
      <ScrollView
        contentContainerStyle={s.page}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={refresh} />
        }
      >
        {header}
        <Text style={s.label}>Recorded {clinicDate(data.date)}</Text>
        <Details
          record={data}
          session={session}
          expire={expire}
          refresh={refresh}
        />
      </ScrollView>
    );
  const after = data.nextCursor;
  return (
    <FlatList
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
      data={data.items}
      keyExtractor={(row) => row.id}
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={7}
      refreshing={false}
      onRefresh={refresh}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <View style={s.empty}>
          <RecordFolder />
          <Text accessibilityRole="header" style={s.title}>
            {title
              ? "No matching reports"
              : "No " + labels[kind].toLowerCase() + " yet"}
          </Text>
        </View>
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => open(item.id)}
          style={({ pressed }) => [s.card, s.row, pressed && s.pressed]}
        >
          <View style={s.iconBox}>
            <Icon name={kind} size={22} />
          </View>
          <View style={s.grow}>
            <Text style={s.title}>{item.title}</Text>
            <Text style={s.note}>{clinicDate(item.date)}</Text>
          </View>
          <Icon name="arrow" size={18} />
        </Pressable>
      )}
      ListFooterComponent={
        page > 1 || after ? (
          <View style={s.stack}>
            <Text style={s.note}>Page {page}</Text>
            {after && <Action label="Next page" onPress={() => next(after)} />}
            {page > 1 && (
              <Action secondary label="Previous page" onPress={previous} />
            )}
          </View>
        ) : undefined
      }
    />
  );
}

function Field({ name, value }: { name: string; value?: string | null }) {
  return value ? (
    <View>
      <Text style={s.label}>{name}</Text>
      <Text style={s.body}>{value}</Text>
    </View>
  ) : null;
}
type Access = Pick<Props, "session" | "expire">;
function Details({
  record: r,
  refresh,
  ...access
}: Access & { record: LibraryDetail; refresh: () => void }) {
  switch (r.kind) {
    case "consultations":
      return (
        <View style={s.card}>
          <Field name="Clinician" value={r.clinician} />
          <Field name="Reason for visit" value={r.chiefComplaint} />
          <Field
            name="Diagnosis"
            value={r.diagnosis || "No diagnosis recorded"}
          />
          <Field name="Advice" value={r.advice} />
          {!!r.tests?.length && (
            <Text style={typography.section}>Tests ordered</Text>
          )}
          {r.tests?.map((t, i) => (
            <Field
              key={i}
              name={t.name}
              value={[t.type, t.notes].filter(Boolean).join(" · ") || "Ordered"}
            />
          ))}
          {!!r.medicines?.length && (
            <Text style={typography.section}>Prescription</Text>
          )}
          {r.medicines?.map((m, i) => (
            <Field
              key={i}
              name={m.name}
              value={[
                m.dosage,
                m.route,
                m.frequency,
                m.duration,
                m.instructions,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
          {r.followUp && (
            <Field
              name="Recorded follow-up date"
              value={clinicDate(r.followUp)}
            />
          )}
          <PrintDocument session={access.session} record={r} />
        </View>
      );
    case "medications":
      return <Prescription session={access.session} prescription={r} />;
    case "reports":
      return (
        <>
          <View style={s.card}>
            <Text style={s.title}>{r.title}</Text>
            {r.uploaded && (
              <Text style={s.note}>
                Patient upload · supplied for reference
              </Text>
            )}
            <Field name="Findings" value={r.findings} />
            {r.results.map((v, i) => {
              const flagged =
                v.flag && v.flag !== "NORMAL" && v.flag !== "UNREVIEWED";
              return (
                <View key={i} style={s.result}>
                  <Text style={typography.label}>{v.analyteName}</Text>
                  <Text style={typography.amount}>
                    {v.value} <Text style={typography.caption}>{v.unit}</Text>
                  </Text>
                  {(v.referenceLow != null || v.referenceHigh != null) && (
                    <Text style={typography.caption}>
                      Lab reference · {v.referenceLow ?? "—"} to{" "}
                      {v.referenceHigh ?? "—"} {v.unit}
                    </Text>
                  )}
                  {!!v.flag && (
                    <Text style={[s.flag, flagged && s.flagged]}>
                      {v.flag.replaceAll("_", " ")}
                    </Text>
                  )}
                </View>
              );
            })}
            {!r.findings && !r.results.length && (
              <Text style={s.note}>No text results available.</Text>
            )}
          </View>
          {r.preview && (
            <>
              <Preview {...access} id={r.id} />
              <Original id={r.id} session={access.session} />
            </>
          )}
          {(r.preview || r.findings || r.results.length > 0) && (
            <Assistant
              session={access.session}
              input={{ kind: "report", reportId: r.id, consent: true }}
            />
          )}
        </>
      );
    case "bills":
      return (
        <View style={s.card}>
          <Text style={s.title}>Invoice · {r.status.toLowerCase()}</Text>
          {r.items.map((item, i) => (
            <Field
              key={i}
              name={item.description}
              value={rupees(item.amount)}
            />
          ))}
          <View style={s.rule} />
          <Field name="Total" value={rupees(r.total)} />
          <Field name="Insurance coverage" value={rupees(r.insurance)} />
          <Field name="Paid" value={rupees(r.paid)} />
          <View style={s.balance}>
            <Text style={typography.eyebrow}>BALANCE DUE</Text>
            <Text style={typography.amount}>{rupees(r.due)}</Text>
          </View>
          {!!r.payments?.length && (
            <RefundDetails id={r.id} session={access.session} />
          )}
          {!!r.payments?.length && (
            <>
              <View style={s.rule} />
              <Text style={s.title}>Recent payments</Text>
              {r.payments.map((payment, i) => (
                <Field
                  key={i}
                  name={
                    payment.method +
                    " · " +
                    new Date(payment.paidAt).toLocaleDateString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })
                  }
                  value={rupees(payment.amount)}
                />
              ))}
            </>
          )}
          <PrintDocument session={access.session} record={r} />
          {r.due > 0 && r.status !== "CANCELLED" && (
            <>
              <InvoiceCheckout
                session={access.session}
                id={r.id}
                due={r.due}
                refresh={refresh}
              />
            </>
          )}
        </View>
      );
  }
}
function Prescription({
  session,
  prescription,
}: {
  session: PatientSession;
  prescription: Extract<LibraryDetail, { kind: "medications" }>;
}) {
  const [log, setLog] =
    useState<Awaited<ReturnType<PatientSession["doses"]>>>();
  const [working, setWorking] = useState("");
  const [error, fail] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void session
      .doses(prescription.id, undefined, controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) {
          fail(false);
          setLog(next);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true);
      });
    return () => controller.abort();
  }, [session, prescription.id, attempt]);
  async function toggle(medicine: string) {
    if (!log || working) return;
    setWorking(medicine);
    try {
      const result = await session.doses(prescription.id, {
        date: log.date,
        medicine,
        taken: !log.taken.includes(medicine),
      });
      setLog(result);
      void feedback("select");
    } catch {
      fail(true);
    } finally {
      setWorking("");
    }
  }
  return (
    <>
      {prescription.prescriber && (
        <Text style={s.title}>Prescribed by {prescription.prescriber}</Text>
      )}
      {log && (
        <Text style={s.note}>
          Personal checklist · {clinicDate(log.date)} IST. Marks reset each day.
        </Text>
      )}
      {error && (
        <Action
          label="Reload daily checklist"
          secondary
          onPress={() => retry((n) => n + 1)}
        />
      )}
      {prescription.medicines.map((m, i) => {
        const taken = m.id && log?.taken.includes(m.id);
        return (
          <View key={m.id ?? i} style={s.card}>
            <Text style={s.title}>{m.name}</Text>
            <Field name="Dosage" value={m.dosage} />
            <Field name="Route" value={m.route} />
            <Field name="Frequency" value={m.frequency} />
            <Field name="Duration" value={m.duration} />
            <Field name="Instructions" value={m.instructions} />
            {m.id && log && !error && (
              <Action
                secondary={Boolean(taken)}
                icon={taken ? "ok" : "medications"}
                label={taken ? "Taken today · Undo" : "Mark as taken today"}
                disabled={!!working}
                busy={working === m.id}
                onPress={() => void toggle(m.id!)}
              />
            )}
          </View>
        );
      })}
    </>
  );
}
function RefundDetails({
  id,
  session,
}: {
  id: string;
  session: PatientSession;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void session
      .invoiceCheckoutAvailable(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setShown(value);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session]);
  if (!shown) return null;
  return (
    <View style={s.stack}>
      <Action
        secondary
        busy={busy}
        label="Check refund status"
        onPress={() => {
          setBusy(true);
          setMessage("");
          void session
            .refundStatus(id)
            .then((result) =>
              setMessage(
                result.checked
                  ? rupees(result.totalRefunded) +
                      " refunded across " +
                      result.checked +
                      " recent online payments. Contact reception for assistance."
                  : "No provider payments recorded.",
              ),
            )
            .catch(() =>
              setMessage(
                "We couldn’t confirm refund status. Check again shortly.",
              ),
            )
            .finally(() => setBusy(false));
        }}
      />
      {!!message && (
        <Text style={s.note} accessibilityLiveRegion="polite">
          {message}
        </Text>
      )}
    </View>
  );
}

function Preview({ session, expire, id }: Access & { id: string }) {
  const [show, toggle] = useState(false);
  const [uri, setUri] = useState<string>();
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(false);
  const { width } = useWindowDimensions();
  const [count, setCount] = useState(1);
  function move(to: number) {
    setUri(undefined);
    fail(false);
    setPage(to);
    setZoom(false);
  }
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!show) return;
    const controller = new AbortController();
    session
      .reportPage(id, page, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) {
          setUri(value.uri);
          setCount(value.count);
        }
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof AuthError && [401, 403].includes(e.status)) expire();
        else fail(true);
      });
    return () => controller.abort();
  }, [show, session, expire, id, page]);
  return (
    <View style={s.stack}>
      <Action
        secondary
        label={show ? "Close preview" : "Preview report"}
        onPress={() => {
          setUri(undefined);
          fail(false);
          move(1);
          toggle(!show);
        }}
      />
      {show && count > 1 && (
        <View style={s.stack}>
          <Text style={s.note}>
            Page {page} of {count}
          </Text>
          <Action
            secondary
            label="Previous page"
            disabled={page <= 1}
            onPress={() => move(page - 1)}
          />
          <Action
            secondary
            label="Next page"
            disabled={page >= count}
            onPress={() => move(page + 1)}
          />
        </View>
      )}
      {show &&
        (failed ? (
          <Text style={s.note}>
            Preview unavailable. Use Save or share original to open the file.
          </Text>
        ) : uri ? (
          <>
            <Text style={s.note}>
              Reduced-size preview. Refer to the original for clinical use.
            </Text>
            <Action
              secondary
              label={zoom ? "Fit to screen" : "Enlarge page"}
              onPress={() => setZoom(!zoom)}
            />
            <ScrollView
              horizontal={zoom}
              scrollEnabled={zoom}
              nestedScrollEnabled
            >
              <Image
                accessibilityLabel="Report preview"
                source={{ uri, cache: "reload" }}
                resizeMode="contain"
                style={[
                  s.image,
                  {
                    width: Math.max(220, width - 40) * (zoom ? 1.8 : 1),
                    height: zoom ? 680 : 360,
                  },
                ]}
                onError={() => fail(true)}
              />
            </ScrollView>
          </>
        ) : (
          <ActivityIndicator />
        ))}
    </View>
  );
}
const s = StyleSheet.create({
  metric: { flexGrow: 1, minWidth: 105, gap: 5 },
  result: {
    borderTopColor: color.line,
    borderTopWidth: 1,
    paddingVertical: 12,
    gap: 5,
  },
  flag: {
    ...typography.eyebrow,
    alignSelf: "flex-start",
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: color.mint,
  },
  flagged: { color: color.danger, backgroundColor: color.dangerWash },
  page: { padding: layout.gutter, gap: 14, paddingBottom: 40 },
  stack: { gap: 14 },
  grow: { flex: 1, gap: 5 },
  wrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  heading: typography.title,
  title: { fontSize: 17, fontFamily: "DMSans_700Bold", color: color.ink },
  label: {
    fontSize: 15,
    flexShrink: 1,
    fontFamily: "DMSans_600SemiBold",
    color: color.accent,
  },
  note: {
    ...typography.caption,
    fontSize: 15,
    lineHeight: 22,
    color: color.muted,
  },
  body: { ...typography.body, fontSize: 17, lineHeight: 25, color: color.ink },
  chip: {
    minHeight: layout.target,
    width: "48%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    justifyContent: "center",
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 14,
    paddingHorizontal: 8,
  },
  full: { width: "100%" },
  selected: { backgroundColor: color.accent, borderColor: color.accent },
  white: { color: color.surface },
  card: {
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: 18,
    padding: 18,
    gap: 14,
  },
  row: { flexDirection: "row", alignItems: "center" },
  pressed: { opacity: 0.7 },
  rule: { height: 1, backgroundColor: color.line },
  image: { width: "100%", height: 420 },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: color.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  balance: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: color.mint,
    gap: 4,
  },
  empty: {
    padding: 22,
    alignItems: "center",
    gap: 12,
    borderRadius: layout.radius,
    backgroundColor: color.pale,
  },
});
