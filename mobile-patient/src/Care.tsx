import { InvoiceCheckout, canUseNativeCheckout } from "./InvoiceCheckout";

import { Reveal } from "./Motion";
import { Icon } from "./Artwork";
import { PortalAction } from "./VisitTools";
import { feedback } from "./feedback";
import { initials, color, layout, patientLayout, typography } from "./theme";
import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
} from "react";
import {
  ActivityIndicator,
  useWindowDimensions,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { type Directory, type Offer } from "@healos/shared";
import { AuthError, type PatientSession } from "./session";
import { Action, Field } from "./Form";
import { clinicDate, clinicTime } from "./visit-display";

type Props = { session: PatientSession; expire: () => void };
const expired = (e: unknown) =>
  e instanceof AuthError && [401, 403, 507].includes(e.status);
type Doctor = Directory["doctors"][number];
const weekday = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  timeZone: "UTC",
});
function day(start: string, offset: number) {
  const d = new Date(start + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
function Loading() {
  return (
    <ActivityIndicator
      color={color.accent}
      accessibilityLabel="Loading"
      size="large"
    />
  );
}
function ErrorText({ message }: { message: string }) {
  return message ? (
    <Text accessibilityRole="alert" style={s.error}>
      {message}
    </Text>
  ) : null;
}
function Page({
  step,
  title,
  children,
}: {
  step?: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        key={title}
        contentContainerStyle={s.page}
        keyboardShouldPersistTaps="handled"
      >
        <Reveal style={s.pageBody}>
          {!!step && (
            <View style={{ gap: 10 }}>
              <Text style={typography.eyebrow}>BOOK A VISIT · {step} OF 3</Text>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {[1, 2, 3].map((i) => (
                  <View
                    key={i}
                    style={{
                      flex: 1,
                      height: 4,
                      borderRadius: 4,
                      backgroundColor: i <= step ? color.accent : color.line,
                    }}
                  />
                ))}
              </View>
            </View>
          )}
          <Text accessibilityRole="header" style={s.heading}>
            {title}
          </Text>
          {children}
        </Reveal>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

type BookingNavigation = { backRef: Ref<() => boolean> };
export function BookVisit({
  backRef,
  session,
  expire,
  open,
}: Props & BookingNavigation & { open: (id: string) => void }) {
  const [directory, setDirectory] = useState<Directory>();
  const [query, search] = useState("");
  const [specialty, filter] = useState("");
  const [limit, show] = useState(8);
  const [selected, select] = useState<Doctor>();
  const [attempt, retry] = useState(0);
  const [failed, fail] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    session
      .doctors(c.signal)
      .then((data) => {
        if (!c.signal.aborted) setDirectory(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          if (expired(e)) expire();
          else fail(true);
        }
      });
    return () => c.abort();
  }, [attempt, session, expire]);
  if (directory && selected)
    return (
      <Schedule
        backRef={backRef}
        doctor={selected}
        today={directory.today}
        session={session}
        expire={expire}
        open={open}
        change={() => select(undefined)}
      />
    );
  const doctors =
    directory?.doctors.filter(
      (d) =>
        (!specialty || d.specialization === specialty) &&
        (d.name + " " + d.specialization)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    ) ?? [];
  return (
    <Page step={1} title="Find the right care">
      <Text style={s.copy}>
        Choose your doctor and date to see available visit and payment options.
      </Text>
      <PendingBooking session={session} open={open} />

      {failed ? (
        <>
          <ErrorText message="We couldn’t load available doctors." />
          <Action
            label="Retry"
            onPress={() => {
              fail(false);
              retry((n) => n + 1);
            }}
          />
        </>
      ) : !directory ? (
        <Loading />
      ) : (
        <>
          <Field
            label="Find a doctor or specialty"
            value={query}
            onChangeText={(v) => {
              search(v);
              show(8);
            }}
          />
          {directory.doctors.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {[
                "",
                ...new Set(
                  directory.doctors
                    .map((d) => d.specialization)
                    .filter(Boolean),
                ),
              ].map((item) => (
                <Pressable
                  key={item}
                  accessibilityRole="button"
                  accessibilityState={{ selected: item === specialty }}
                  onPress={() => {
                    filter(item);
                    show(8);
                    void feedback("select");
                  }}
                  style={{
                    minHeight: 48,
                    justifyContent: "center",
                    backgroundColor:
                      item === specialty ? color.accent : color.pale,
                    borderRadius: 16,
                    paddingHorizontal: 16,
                  }}
                >
                  <Text
                    style={[
                      typography.label,
                      {
                        color: item === specialty ? color.surface : color.deep,
                      },
                    ]}
                  >
                    {item || "All specialties"}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!doctors.length && (
            <Text style={s.copy}>
              {query
                ? "No matches. Try another name or specialty."
                : "No doctors have open schedules."}
            </Text>
          )}
          {doctors.slice(0, limit).map((d) => (
            <Pressable
              key={d._id}
              accessibilityRole="button"
              onPress={() => {
                void feedback("select");
                select(d);
              }}
              style={({ pressed }) => [s.card, pressed && s.pressed]}
            >
              <View style={s.clinician}>
                <View style={s.avatar}>
                  <Text style={typography.section}>{initials(d.name)}</Text>
                </View>
                <View style={s.grow}>
                  <Text style={s.name}>{d.name}</Text>
                  <Text style={s.copy}>{d.specialization}</Text>
                </View>
                <Icon name="doctor" size={21} />
              </View>
              <View style={s.fee}>
                <Text style={s.copy}>₹{d.consultationFee} at clinic</Text>
                <View style={s.clinician}>
                  <Text style={s.link}>Check dates</Text>
                  <Icon name="forward" size={17} />
                </View>
              </View>
            </Pressable>
          ))}
          {doctors.length > limit && (
            <Action
              secondary
              label="More doctors"
              onPress={() => show(limit + 8)}
            />
          )}
        </>
      )}
    </Page>
  );
}

function PendingBooking({
  session,
  open,
}: {
  session: PatientSession;
  open: (id: string) => void;
}) {
  const [hold, setHold] =
    useState<Awaited<ReturnType<PatientSession["pendingAdvance"]>>>();
  useEffect(() => {
    if (!canUseNativeCheckout) return;
    const controller = new AbortController();
    void session
      .pendingAdvance(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setHold(result);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session]);
  if (!hold) return null;
  return (
    <View style={s.clinician}>
      <View style={s.grow}>
        <Text style={s.name}>Booking awaiting payment</Text>
        <Text style={s.copy}>
          {clinicDate(hold.date)} · {clinicTime(hold.timeSlot)} IST · ₹
          {hold.advance} advance
        </Text>
        <InvoiceCheckout
          advance
          session={session}
          id={hold.id}
          due={Math.round(hold.advance * 100)}
          refresh={() => open(hold.id)}
        />
      </View>
    </View>
  );
}

function Schedule({
  backRef,
  doctor,
  today,
  session,
  expire,
  open,
  change,
}: Props &
  BookingNavigation & {
    doctor: Doctor;
    today: string;
    open: (id: string) => void;
    change: () => void;
  }) {
  const { width, fontScale } = useWindowDimensions();
  const { daySize } = patientLayout(width, fontScale);
  const [offset, setOffset] = useState(0);
  const [mode, setMode] = useState<"CASH" | "IN_PERSON" | "TELECONSULT">(
    "CASH",
  );
  const date = day(today, offset);
  const [offer, setOffer] = useState<Offer>();
  const [coupons, setCoupons] = useState<
    { id: string; discount: number; title: string }[]
  >([]);
  const [selected, select] = useState<string>();
  const coupon = coupons.find((c) => c.id === selected);
  const total = offer?.available
    ? Math.round((offer.consultationFee - (coupon?.discount ?? 0)) * 100) / 100
    : 0;
  const advance = offer?.available ? Math.min(offer.advance ?? 0, total) : 0;
  useEffect(() => {
    let active = true;
    void session
      .inbox()
      .then((data) => {
        if (active)
          setCoupons(
            data.items.flatMap((i) =>
              i.discount
                ? [{ id: i.id, discount: i.discount, title: i.title }]
                : [],
            ),
          );
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [session]);
  const [reason, setReason] = useState("");
  const [attempt, retry] = useState(0);
  const [error, setError] = useState("");
  const [notice, notify] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState(false);
  const [uncertain, freeze] = useState(false);
  const [receipt, confirm] =
    useState<Awaited<ReturnType<PatientSession["book"]>>>();
  const submitting = useRef(false);
  const alive = useRef(true);
  // Both Back controls return to the filtered doctor list. Avoid leaving mid-request.
  useImperativeHandle(
    backRef,
    () => () => {
      if (submitting.current) return true;
      if (receipt || uncertain) return false;
      if (review) {
        setReview(false);
        return true;
      }
      change();
      return true;
    },
    [change, receipt, uncertain, review],
  );
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const c = new AbortController();
    session
      .availability(doctor._id, date, c.signal)
      .then((data) => {
        if (!c.signal.aborted) setOffer(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          if (expired(e)) expire();
          else setError("Couldn’t check this date. Please try again.");
        }
      });
    return () => c.abort();
  }, [session, doctor, date, attempt, expire]);
  function choose(i: number) {
    if (i === offset || busy || uncertain) return;
    setOffer(undefined);
    setError("");
    notify("");
    void feedback("select");
    select(undefined);
    setOffset(i);
  }
  async function submit() {
    if (!offer?.available || submitting.current) return;
    if (reason.trim().length < 3) {
      setError("Enter at least three characters for your visit reason.");
      return;
    }
    if (!review) {
      setError("");
      setReview(true);
      void feedback("select");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    notify("");
    try {
      const result = await session.book(
        {
          doctorId: doctor._id,
          date,
          expectedSlot: offer.nextSlot,
          expectedFee: total,
          ...(coupon ? { coupon: coupon.id } : {}),
          reason,
          ...(mode !== "CASH" && offer.advance
            ? { online: { type: mode, advance } }
            : {}),
        },
        offer.key,
      );
      if (alive.current) {
        setReason("");
        confirm(result);
        void feedback("success", true);
      }
    } catch (e) {
      if (!alive.current) return;
      if (expired(e)) {
        expire();
        return;
      }
      if (e instanceof AuthError && [400, 404, 409].includes(e.status)) {
        select(undefined);
        freeze(false);
        setReview(false);
        setOffer(undefined);
        notify(
          "The offer changed. Review the latest availability before booking.",
        );
        retry((n) => n + 1);
      } else {
        freeze(true);
        setError(
          "We couldn’t confirm the result. Retry this same request or check Upcoming before booking again.",
        );
      }
    } finally {
      submitting.current = false;
      if (alive.current) setBusy(false);
    }
  }
  if (receipt?.paymentPending && offer?.available && offer.advance)
    return (
      <Page title="Booking awaiting payment">
        <Text style={s.name}>
          {clinicDate(receipt.date)} · {clinicTime(receipt.timeSlot)} IST
        </Text>
        <Text style={s.copy}>
          Booking is confirmed after the ₹{advance} advance is captured. Reopen
          Book a visit to resume if you leave checkout.
        </Text>
        <InvoiceCheckout
          advance
          session={session}
          id={receipt.id}
          due={Math.round(advance * 100)}
          refresh={() => open(receipt.id)}
        />
      </Page>
    );
  if (receipt)
    return (
      <Page title="Visit booked">
        <View style={s.hero}>
          <Text style={s.gold}>Pending confirmation</Text>
          <Text style={s.big}>{clinicDate(receipt.date)}</Text>
          <Text style={s.big}>{clinicTime(receipt.timeSlot)} IST</Text>
          <Text style={s.white}>
            Arrive by {clinicTime(receipt.arrivalTime)}
          </Text>
        </View>
        <Text style={s.name}>{doctor.name}</Text>
        <Text style={s.copy}>
          {doctor.specialization} · ₹{receipt.amount} due at the clinic
        </Text>
        <Text style={s.copy}>For cancellation, contact reception.</Text>
        <Action label="View appointment" onPress={() => open(receipt.id)} />
      </Page>
    );
  if (review && offer?.available) {
    const online = mode !== "CASH" && advance > 0;
    const rows = [
      ["Date", clinicDate(date)],
      ["Clinic time", clinicTime(offer.nextSlot) + " IST"],
      [
        "Visit",
        online && mode === "TELECONSULT" ? "Video consultation" : "In person",
      ],
      ["Consultation", "₹" + offer.consultationFee],
      ...(coupon ? [["Discount", "−₹" + coupon.discount]] : []),
      ["Total", "₹" + total],
      ...(online
        ? [
            ["Advance at checkout", "₹" + advance],
            [
              "Remaining",
              "₹" + (Math.round(total * 100) - Math.round(advance * 100)) / 100,
            ],
          ]
        : [["Payment", "At the clinic"]]),
    ];
    return (
      <Page step={3} title="Review your visit">
        <View style={[s.card, { backgroundColor: color.pale }]}>
          <View style={s.clinician}>
            <View style={s.avatar}>
              <Text style={typography.section}>{initials(doctor.name)}</Text>
            </View>
            <View style={s.grow}>
              <Text style={s.name}>{doctor.name}</Text>
              <Text style={s.copy}>{doctor.specialization}</Text>
            </View>
          </View>
          {rows.map(([label, value]) => (
            <View key={label} style={s.fee}>
              <Text style={typography.caption}>{label}</Text>
              <Text style={typography.label}>{value}</Text>
            </View>
          ))}
        </View>
        <View style={s.card}>
          <Text style={typography.eyebrow}>REASON FOR VISIT</Text>
          <Text style={typography.body}>{reason.trim()}</Text>
        </View>
        <Text style={typography.caption}>
          {online
            ? "Reserve this slot first. You’ll review the advance before paying."
            : "The clinic will confirm your booking. Contact reception for cancellations."}
        </Text>
        <ErrorText message={error} />
        <Action
          label={
            uncertain
              ? "Retry same booking"
              : online
                ? "Reserve and continue"
                : "Confirm booking"
          }
          icon="ok"
          busy={busy}
          onPress={() => void submit()}
        />
        {!uncertain && (
          <Action
            label="Edit visit"
            secondary
            disabled={busy}
            onPress={() => setReview(false)}
          />
        )}
      </Page>
    );
  }
  const week = Math.floor(offset / 7) * 7;
  return (
    <Page step={2} title="Choose a date">
      <View style={s.clinician}>
        <View style={s.grow}>
          <Text style={s.name}>{doctor.name}</Text>
          <Text style={s.copy}>{doctor.specialization}</Text>
        </View>
        <Action
          secondary
          label="Change"
          disabled={busy || uncertain}
          onPress={change}
        />
      </View>
      <View style={s.row}>
        <Action
          secondary
          label="Previous week"
          disabled={week === 0 || busy || uncertain}
          onPress={() => choose(week - 7)}
        />
        <Action
          secondary
          label="Next week"
          disabled={busy || uncertain}
          onPress={() => choose(week + 7)}
        />
      </View>
      <Text style={s.name} accessibilityLiveRegion="polite">
        {clinicDate(date)}
      </Text>
      <View style={s.grid}>
        {Array.from({ length: 7 }, (_, i) => week + i).map((i) => (
          <Pressable
            accessibilityLabel={clinicDate(day(today, i))}
            key={i}
            accessibilityRole="button"
            accessibilityState={{
              selected: i === offset,
              disabled: busy || uncertain,
            }}
            disabled={busy || uncertain}
            style={({ pressed }) => [
              s.day,
              { width: daySize },
              i === offset && s.chosen,
              pressed && s.pressed,
            ]}
            onPress={() => choose(i)}
          >
            <Text style={[s.weekday, i === offset && s.white]}>
              {weekday.format(new Date(day(today, i) + "T00:00:00Z"))}
            </Text>
            <Text style={[s.dayNumber, i === offset && s.daySelected]}>
              {day(today, i).slice(-2)}
            </Text>
          </Pressable>
        ))}
      </View>
      {notice && (
        <Text accessibilityLiveRegion="polite" style={s.copy}>
          {notice}
        </Text>
      )}
      {!offer ? (
        error ? (
          <Action
            label="Retry availability"
            secondary
            onPress={() => {
              setError("");
              retry((n) => n + 1);
            }}
          />
        ) : (
          <Loading />
        )
      ) : !offer.available ? (
        <Text style={s.copy}>No open slots. Choose another date.</Text>
      ) : (
        <>
          <View style={s.hero}>
            <Text style={s.gold}>Earliest available slot</Text>
            <Text style={s.big}>{clinicTime(offer.nextSlot)} IST</Text>
            <Text style={s.white}>
              {offer.slotsRemaining} left · ₹{total} consultation fee
            </Text>
          </View>
          {coupons
            .filter((c) => c.discount < offer.consultationFee)
            .map((c) => (
              <Action
                key={c.id}
                secondary={selected !== c.id}
                disabled={busy || uncertain}
                label={
                  (selected === c.id ? "Remove" : "Apply") +
                  " ₹" +
                  c.discount +
                  " off · " +
                  c.title
                }
                onPress={() => select(selected === c.id ? undefined : c.id)}
              />
            ))}
          {coupon && (
            <Text style={s.copy}>
              One use. Reserving this slot uses the discount, even if you later
              cancel.
            </Text>
          )}
          {canUseNativeCheckout && Boolean(offer.advance) && (
            <View style={s.row}>
              <Action
                secondary={mode !== "CASH"}
                disabled={busy || uncertain}
                label="Pay at clinic"
                onPress={() => setMode("CASH")}
              />
              <Action
                secondary={mode !== "IN_PERSON"}
                disabled={busy || uncertain}
                label="Clinic visit · advance"
                onPress={() => setMode("IN_PERSON")}
              />
              <Action
                secondary={mode !== "TELECONSULT"}
                disabled={busy || uncertain}
                label="Video visit · advance"
                onPress={() => setMode("TELECONSULT")}
              />
            </View>
          )}
          {(!offer.advance || !canUseNativeCheckout) && (
            <PortalAction page="book" />
          )}
          <Field
            label="Reason for visit"
            placeholder="Brief reason only"
            maxLength={300}
            editable={!busy && !uncertain}
            value={reason}
            onChangeText={setReason}
          />
          <Text style={s.copy}>
            The clinic assigns the earliest available time. Pay-at-clinic visits
            can only be cancelled through reception.
          </Text>
        </>
      )}
      <ErrorText message={error} />
      {offer?.available && (
        <Action
          label="Review visit"
          icon="forward"
          busy={busy}
          onPress={() => void submit()}
        />
      )}
    </Page>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1, gap: 4 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.mint,
  },
  clinician: { flexDirection: "row", alignItems: "center", gap: 12 },
  fee: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderColor: color.line,
  },
  weekday: { fontSize: 14, color: color.muted },
  dayNumber: { color: color.ink, fontSize: 19, fontFamily: "DMSans_700Bold" },
  daySelected: { color: color.surface },
  page: { padding: layout.gutter, paddingBottom: 42 },
  pageBody: { gap: 16 },
  heading: typography.title,
  name: { fontSize: 19, fontFamily: "DMSans_700Bold", color: color.ink },
  copy: { fontSize: 16, lineHeight: 23, color: color.muted },
  card: {
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: color.line,
    backgroundColor: color.surface,
    gap: 6,
  },
  link: { fontFamily: "DMSans_600SemiBold", fontSize: 15, color: color.accent },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  day: {
    borderColor: color.field,
    borderWidth: 1,
    backgroundColor: color.surface,
    minHeight: 64,
    minWidth: layout.target,
    alignItems: "center",
    gap: 4,
    justifyContent: "center",
    borderRadius: 12,
    paddingHorizontal: 3,
  },
  pressed: { opacity: 0.75 },
  chosen: {
    backgroundColor: color.accent,
    borderColor: color.accent,
    borderWidth: 1,
  },
  hero: {
    backgroundColor: color.accent,
    borderRadius: layout.panelRadius,
    padding: 20,
    gap: 8,
  },
  gold: { color: color.gold, fontFamily: "DMSans_600SemiBold", fontSize: 16 },
  white: { fontSize: 16, color: color.surface },
  big: {
    fontSize: 28,
    color: color.inverse,
    fontFamily: "DMSans_700Bold",
    fontVariant: ["tabular-nums"],
  },
  error: { fontSize: 16, color: color.danger, lineHeight: 22 },
});
