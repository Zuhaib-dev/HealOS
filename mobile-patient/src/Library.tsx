import { Reveal } from "./Motion";
import { Icon } from "./Artwork";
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
import { PortalAction } from "./VisitTools";
import { AuthError, type PatientSession } from "./session";
import { clinicDate } from "./visit-display";
import { Action } from "./Form";

const labels = {
  consultations: "Consultations",
  medications: "Medications",
  reports: "Reports",
  bills: "Bills",
};
const hints = {
  consultations:
    "Completed consultations only. Dates show when the record was created.",
  medications:
    "Prescription history only. Past prescriptions may no longer apply. Confirm current medicines with your clinician.",
  reports: "Verified reports only. Open a report to see available results.",
  bills: "Read-only invoices. Check the web portal for payment options.",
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
  const [pages, setPages] = useState<string[]>([]);
  return (
    <Reader
      {...props}
      key={props.id ?? "page-" + pages.length}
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
}: Props & {
  cursor?: string;
  page: number;
  previous: () => void;
  next: (c: string) => void;
}) {
  const [data, setData] = useState<Page | LibraryDetail>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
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
      : session.records(kind, cursor, signal);
    request
      .then((value) => {
        if (!signal.aborted) setData(value);
      })
      .catch((e) => {
        if (signal.aborted) return;
        if (e instanceof AuthError && [401, 403].includes(e.status)) expire();
        else setError(true);
      });
    return () => controller.abort();
  }, [session, expire, id, kind, cursor, attempt]);

  const { width, fontScale } = useWindowDimensions();
  const { stackFilters } = patientLayout(width, fontScale);
  const header = (
    <Reveal style={s.stack} key={id ?? kind}>
      <Text style={s.heading} accessibilityRole="header">
        {id ? labels[kind] : "My records"}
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
      <Text style={s.note}>{hints[kind]}</Text>
    </Reveal>
  );
  if (!data)
    return (
      <ScrollView contentContainerStyle={s.page}>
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
          <Icon name={kind} size={30} />
          <Text accessibilityRole="header" style={s.title}>
            No {labels[kind].toLowerCase()} yet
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
          <Field
            name="Diagnosis"
            value={r.diagnosis || "No diagnosis recorded"}
          />
          <Field name="Advice" value={r.advice} />
          {r.followUp && (
            <Field
              name="Recorded follow-up date"
              value={clinicDate(r.followUp)}
            />
          )}
        </View>
      );
    case "medications":
      return (
        <>
          {r.medicines.map((m, i) => (
            <View key={i} style={s.card}>
              <Text style={s.title}>{m.name}</Text>
              <Field name="Dosage" value={m.dosage} />
              <Field name="Route" value={m.route} />
              <Field name="Frequency" value={m.frequency} />
              <Field name="Duration" value={m.duration} />
              <Field name="Instructions" value={m.instructions} />
            </View>
          ))}
        </>
      );
    case "reports":
      return (
        <>
          <View style={s.card}>
            <Text style={s.title}>{r.title}</Text>
            <Field name="Findings" value={r.findings} />
            {r.results.map((v, i) => (
              <Field
                key={i}
                name={v.analyteName}
                value={[v.value, v.unit, v.flag?.replaceAll("_", " ")]
                  .filter(Boolean)
                  .join("  ")}
              />
            ))}
            {!r.findings && !r.results.length && (
              <Text style={s.note}>No text results available.</Text>
            )}
          </View>
          {r.preview ? (
            <Preview {...access} id={r.id} />
          ) : (
            <Text style={s.note}>
              No mobile preview. Check the web portal for the original.
            </Text>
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
          {r.due > 0 && r.status !== "CANCELLED" && (
            <>
              <InvoiceCheckout
                session={access.session}
                id={r.id}
                due={r.due}
                refresh={refresh}
              />
              <PortalAction page="billing" />
            </>
          )}
        </View>
      );
  }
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
        label="Check test refund status"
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
            Preview unavailable. Check the web portal for the original.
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
  page: { padding: layout.gutter, gap: 14, paddingBottom: 40 },
  stack: { gap: 14 },
  grow: { flex: 1, gap: 5 },
  wrap: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  heading: typography.title,
  title: { fontSize: 17, fontWeight: "700", color: color.ink },
  label: {
    fontSize: 15,
    flexShrink: 1,
    fontWeight: "600",
    color: color.accent,
  },
  note: { fontSize: 15, lineHeight: 22, color: color.muted },
  body: { fontSize: 17, lineHeight: 25, color: color.ink },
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
    alignItems: "flex-start",
    gap: 12,
    borderRadius: layout.radius,
    backgroundColor: color.pale,
  },
});
