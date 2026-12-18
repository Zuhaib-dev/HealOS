import { PatientAlerts } from "./PatientAlerts";
import { AlertInbox, useAlertTap } from "./AlertInbox";

import { MessageVisits } from "./MessageVisits";
import { NativeCall } from "./NativeCall";
import { VisitTools } from "./VisitTools";
import { feedback } from "./feedback";
import { Reveal } from "./Motion";
import {
  greeting,
  initials,
  color,
  patientLayout,
  layout,
  typography,
} from "./theme";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  useWindowDimensions,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type {
  AlertKind,
  LibraryKind,
  Visit,
  VisitDetail,
  VisitView,
} from "@healos/shared";
import { HealOSMark, Icon, Hospital } from "./Artwork";
import { BookVisit } from "./Care";
import { Profile } from "./Profile";
import { Health, HealthSummary, useOverview } from "./HealthOverview";
import { Library } from "./Library";
import { Action } from "./Form";
import { AuthError, type PatientSession } from "./session";
import {
  clinicDate,
  clinicTime,
  doctor,
  slot,
  statusLabel,
  visitType,
} from "./visit-display";

const tabs = [
  { id: "home", label: "Home" },
  { id: "upcoming", label: "Care" },
  { id: "records", label: "Records" },
  { id: "vitals", label: "Health" },
  { id: "profile", label: "Profile" },
] as const;
type Tab = "home" | VisitView;
type Props = {
  session: PatientSession;
  exit: (lock?: boolean, info?: string) => void;
};
const shortcuts = [
  ["book", "Book a visit"],
  ["records", "My records"],
  ["messages", "Messages"],
] as const;
type Shortcut = (typeof shortcuts)[number][0] | LibraryKind | "vitals";
type ScreenProps = Props & {
  go: (destination: Shortcut, recordId?: string) => void;
  switchVisits: (value: VisitView) => void;
  tab: Tab;
  id?: string;
  open: (id: string) => void;
  joinCall: (id: string) => void;
};

export function Visits({
  session,
  exit,
  covered,
  activity,
}: Props & { covered: boolean; activity: () => void }) {
  const { width, fontScale } = useWindowDimensions();
  const { compactTabs } = patientLayout(width, fontScale);
  const bookingBack = useRef<(() => boolean) | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [tool, setTool] = useState<
    "inbox" | "booking" | "profile" | "messages" | "vitals"
  >();
  const expire = useCallback(
    () => exit(false, "Session expired. Please sign in again."),
    [exit],
  );
  const [tab, setTab] = useState<Tab | "records">("home");
  const [kind, setKind] = useState<LibraryKind>("consultations");
  const [id, open] = useState<string>();
  const [call, setCall] = useState<string>();
  useEffect(() => {
    if (!covered && !call) return session.watchUpdates();
  }, [covered, call, session]);
  const routeAlert = useCallback((event: AlertKind) => {
    open(undefined);
    setTool(undefined);
    if (event === "message") setTool("messages");
    else if (
      event === "report" ||
      event === "billing" ||
      event === "medicine"
    ) {
      setTab("records");
      setKind(
        event === "report"
          ? "reports"
          : event === "medicine"
            ? "medications"
            : "bills",
      );
    } else if (event === "cancelled") setTab("history");
    else if (["reminder", "visit", "confirmed"].includes(event))
      setTab("upcoming");
    else setTool("inbox");
  }, []);
  useAlertTap(
    covered ||
      !!call ||
      (!!tool && tool !== "vitals" && tool !== "profile") ||
      editingProfile ||
      !!id,
    routeAlert,
  );
  const primary = !id && (!tool || tool === "vitals" || tool === "profile");
  const endCall = useCallback(() => setCall(undefined), []);
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (call) {
          endCall();
          return true;
        }
        if (bookingBack.current?.()) return true;
        if (tool) {
          setTool(undefined);
          return true;
        }
        if (id) {
          open(undefined);
          return true;
        }
        if (tab !== "home") {
          setTab("home");
          return true;
        }
        return false;
      },
    );
    return () => subscription.remove();
  }, [tab, id, tool, call, endCall]);
  if (call)
    return (
      <NativeCall
        activity={activity}
        id={call}
        session={session}
        close={endCall}
        covered={covered}
      />
    );
  if (
    covered &&
    !session.isNativePickerOpen() &&
    !session.isNativeCheckoutOpen()
  )
    return (
      <View style={s.cover}>
        <HealOSMark />
        <Text style={s.brand}>HealOS</Text>
      </View>
    );
  return (
    <View style={s.frame}>
      <View style={s.header}>
        {!primary ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (bookingBack.current?.()) return;
              open(undefined);
              setTool(undefined);
            }}
            style={({ pressed }) => [s.back, pressed && s.pressed]}
          >
            <Icon name="back" size={20} />
            <Text style={s.link}>Back</Text>
          </Pressable>
        ) : (
          <View style={s.brandRow}>
            <HealOSMark />
            <View>
              <Text style={s.brand}>
                HealOS<Text style={{ color: color.ochre }}>.</Text>
              </Text>
              <Text style={s.brandCaption}>
                {process.env.EXPO_PUBLIC_PRIVATE_TEST === "1"
                  ? "Private test"
                  : "Patient portal"}
              </Text>
            </View>
          </View>
        )}
        {primary && !editingProfile && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            style={s.accountButton}
            onPress={() => setTool("inbox")}
          >
            <Icon name="bell" size={23} />
          </Pressable>
        )}
      </View>
      {tool === "inbox" ? (
        <AlertInbox session={session} go={routeAlert} expire={expire} />
      ) : tool === "booking" ? (
        <BookVisit
          backRef={bookingBack}
          session={session}
          expire={expire}
          open={(value) => {
            setTool(undefined);
            setTab("upcoming");
            open(value);
          }}
        />
      ) : tool === "messages" ? (
        <MessageVisits
          session={session}
          expire={expire}
          open={(value) => {
            setTool(undefined);
            setTab("upcoming");
            open(value);
          }}
        />
      ) : tool === "vitals" ? (
        <Health
          session={session}
          expire={expire}
          results={() => {
            setKind("reports");
            setTab("records");
            setTool(undefined);
          }}
        />
      ) : tool === "profile" ? (
        <Profile
          onEditing={setEditingProfile}
          session={session}
          expire={expire}
          signOut={() => exit()}
        />
      ) : tab === "records" ? (
        <Library
          kind={kind}
          setKind={setKind}
          session={session}
          expire={expire}
          id={id}
          open={open}
        />
      ) : (
        <>
          <VisitContent
            switchVisits={setTab}
            go={(destination, recordId) => {
              void feedback("select");
              if (destination === "vitals") setTool("vitals");
              else if (destination === "messages") setTool("messages");
              else if (destination === "book") setTool("booking");
              else {
                setKind(
                  destination === "records" ? "consultations" : destination,
                );
                open(recordId);
                setTab("records");
              }
            }}
            key={id ?? tab}
            tab={tab}
            id={id}
            open={open}
            joinCall={setCall}
            session={session}
            exit={exit}
          />
        </>
      )}
      {primary && !editingProfile && (
        <View
          style={[s.tabs, compactTabs && s.wrapTabs]}
          accessibilityRole="tablist"
        >
          {tabs.map((item) => {
            const selected =
              (tool ?? (tab === "history" ? "upcoming" : tab)) === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={item.label}
                onPress={() => {
                  if (!selected) {
                    void feedback("select");
                    if (item.id === "vitals" || item.id === "profile")
                      setTool(item.id);
                    else {
                      setTool(undefined);
                      setTab(item.id);
                    }
                  }
                }}
                style={({ pressed }) => [
                  s.tab,
                  compactTabs && s.wideTab,
                  pressed && s.pressed,
                ]}
              >
                <View style={[s.tabIcon, selected && s.active]}>
                  <Icon
                    name={item.id === "upcoming" ? "doctor" : item.id}
                    size={22}
                    tint={selected ? color.accent : color.muted}
                  />
                </View>
                <Text style={[s.tabLabel, selected && s.selected]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {covered && (
        <View
          accessibilityViewIsModal
          style={[
            StyleSheet.absoluteFill,
            s.cover,
            { backgroundColor: color.paper },
          ]}
        >
          <HealOSMark />
        </View>
      )}
    </View>
  );
}

type State = {
  visits: VisitDetail[];
  cursor?: string;
  loading: "first" | "refresh" | "more" | null;
  error?: string;
};
const empty: State = { visits: [], loading: "first" };
function errorMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 0)
      return "Unable to connect. Check your connection and try again.";
    if (error.status === 404) return "This appointment is no longer available.";
    if (error.status === 429)
      return "Please wait a moment before trying again.";
  }
  return "We couldn’t load your visits. Please try again.";
}

// Remount on navigation or foreground return. Neither the rows nor the
// cursor survive sign-out, backgrounding or an account change.
function VisitContent({
  go,
  switchVisits,
  tab,
  id,
  open,
  session,
  exit,
  joinCall,
}: ScreenProps) {
  const [state, setState] = useState<State>(empty);
  const active = useRef<AbortController | null>(null);
  const load = useCallback(
    async (kind: NonNullable<State["loading"]>, cursor?: string) => {
      if (active.current && kind === "more") return;
      active.current?.abort();
      const request = new AbortController();
      active.current = request;
      const { signal } = request;
      setState((prev) => ({ ...prev, loading: kind, error: undefined }));
      try {
        let visits: VisitDetail[];
        let next: string | undefined;
        if (id) {
          visits = [await session.visitDetail(id, signal)];
        } else if (tab === "home") {
          const visit = await session.nextVisit(signal);
          visits = visit ? [visit] : [];
        } else {
          const page = await session.visits(tab, cursor, signal);
          visits = page.visits;
          next = page.nextCursor ?? undefined;
        }
        if (signal.aborted) return;
        setState((prev) => {
          const seen = new Set(cursor ? prev.visits.map((v) => v.id) : []);
          const rows = cursor
            ? [...prev.visits, ...visits.filter((v) => !seen.has(v.id))]
            : visits;
          return { loading: null, visits: rows, cursor: next };
        });
      } catch (error) {
        if (signal.aborted) return;
        if (
          error instanceof AuthError &&
          [401, 403, 507].includes(error.status)
        ) {
          exit(false, "Your session ended. Please sign in again.");
          return;
        }
        setState((prev) => ({
          ...(cursor ? prev : empty),
          loading: null,
          error: errorMessage(error),
        }));
      } finally {
        if (active.current === request) active.current = null;
      }
    },
    [tab, id, session, exit],
  );
  useEffect(() => {
    void load("first");
    return () => active.current?.abort();
  }, [load]);

  useEffect(
    () =>
      session.onUpdate(() => {
        if (!id && !active.current) void load("refresh");
      }),
    [load, id, session],
  );
  const home = tab === "home" && !id;
  const onExpire = useCallback(
    () => exit(false, "Session expired. Please sign in again."),
    [exit],
  );
  const [revision, bump] = useState(0);
  const overview = useOverview(session, onExpire, home);
  const { visits, loading, cursor, error } = state;
  return (
    <Reveal style={s.flex}>
      <FlatList<VisitDetail>
        style={s.flex}
        contentContainerStyle={s.page}
        data={visits}
        keyExtractor={(item) => item.id}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        refreshing={loading === "refresh"}
        onRefresh={() => {
          void load("refresh");
          if (home) {
            overview.reload();
            bump((n) => n + 1);
          }
        }}
        ListHeaderComponent={
          <View style={s.heading}>
            {home && (
              <View style={s.greeting}>
                <Text style={typography.eyebrow}>
                  {new Date()
                    .toLocaleDateString("en-IN", {
                      weekday: "long",
                      month: "short",
                      day: "numeric",
                    })
                    .toUpperCase()}
                </Text>
                <Text accessibilityRole="header" style={typography.title}>
                  {overview.data?.name
                    ? greeting(new Date().getHours()) +
                      ", " +
                      overview.data.name.trim().split(/\s+/)[0]
                    : greeting(new Date().getHours())}
                </Text>
                <Text style={typography.caption}>Your health at a glance</Text>
                <PatientAlerts session={session} welcome />
              </View>
            )}
            {!home && !id && (
              <View style={{ gap: 14 }}>
                <Text style={typography.eyebrow}>YOUR CARE</Text>
                <Text style={typography.title}>Appointments</Text>
                <Action
                  label="Book a visit"
                  icon="book"
                  onPress={() => go("book")}
                />
                <View style={s.strip}>
                  {(["upcoming", "history"] as const).map((view) => (
                    <Pressable
                      key={view}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: view === tab }}
                      onPress={() => {
                        void feedback("select");
                        switchVisits(view);
                      }}
                      style={[s.segment, tab === view && s.active]}
                    >
                      <Text style={typography.label}>
                        {view === "history" ? "History" : "Upcoming"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
            {!!id && (
              <View style={s.clinician}>
                <View style={[s.flex, s.titleBlock]}>
                  <Text accessibilityRole="header" style={s.title}>
                    Visit details
                  </Text>
                  <View style={s.inline}>
                    <Icon name="clock" size={16} tint={color.muted} />
                    <Text style={s.caption}>Clinic time · India (IST)</Text>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh visit details"
                  accessibilityState={{
                    disabled: !!loading,
                    busy: !!loading,
                  }}
                  disabled={!!loading}
                  onPress={() => void load("refresh")}
                  style={({ pressed }) => [s.refresh, pressed && s.pressed]}
                >
                  <Icon name="refresh" />
                </Pressable>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) =>
          id ? (
            <>
              <Detail visit={item} />
              <VisitTools
                key={[item.id, item.date, item.status].join("-")}
                refresh={() => void load("refresh")}
                visit={item}
                joinCall={() => joinCall(item.id)}
                session={session}
                expire={() => exit(false, "Please sign in again.")}
              />
            </>
          ) : (
            <VisitCard
              visit={item}
              featured={home}
              onPress={() => open(item.id)}
            />
          )
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator
              style={s.spinner}
              accessibilityLabel="Loading appointments"
              color={color.accent}
              size="large"
            />
          ) : error ? undefined : (
            <View style={s.card}>
              {home ? (
                <View style={{ width: 156, height: 81, alignSelf: "center" }}>
                  <Hospital />
                </View>
              ) : (
                <View style={s.iconTile}>
                  <Icon
                    name={tab === "history" ? "history" : "calendarSearch"}
                    size={24}
                  />
                </View>
              )}
              <Text style={s.name}>
                {tab === "history"
                  ? "No visit history yet"
                  : "No upcoming visits"}
              </Text>
              <Text style={s.copy}>
                {tab === "history"
                  ? "Past and cancelled appointments will appear here."
                  : "When you have an appointment, you’ll see it here."}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          <View style={s.footer}>
            {home && <QuickActions go={go} />}
            {home && overview.data && (
              <HealthSummary data={overview.data} open={() => go("vitals")} />
            )}
            {home && overview.failed && (
              <Action
                secondary
                label="Reload health snapshot"
                onPress={overview.reload}
              />
            )}
            {error ? (
              <>
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={s.error}
                >
                  {error}
                </Text>
                <Action
                  label="Try again"
                  onPress={() => void load(cursor ? "more" : "first", cursor)}
                />
              </>
            ) : cursor ? (
              <Action
                secondary
                label="Load more visits"
                busy={loading === "more"}
                disabled={Boolean(loading)}
                onPress={() => void load("more", cursor)}
              />
            ) : !loading && !home ? (
              <Action
                secondary
                label="Refresh"
                onPress={() => void load("refresh")}
              />
            ) : null}
            {home && <DailyCare key={revision} go={go} session={session} />}
            {home && <Notices session={session} exit={exit} />}
          </View>
        }
      />
    </Reveal>
  );
}

function QuickActions({ go }: Pick<ScreenProps, "go">) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = (width - 2 * layout.gutter) / 3 < 82 * fontScale;
  return (
    <View style={[s.strip, stacked && { flexDirection: "column" }]}>
      {shortcuts.map(([key, label], index) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          onPress={() => go(key)}
          style={({ pressed }) => [
            s.segment,
            stacked && { flexDirection: "row", flex: undefined },
            index > 0 &&
              !stacked && { borderLeftWidth: 1, borderColor: color.line },
            pressed && s.pressed,
          ]}
        >
          <View
            style={[
              s.iconTile,
              {
                width: 34,
                height: 34,
                borderRadius: 11,
                backgroundColor:
                  index === 1
                    ? color.sky
                    : index === 2
                      ? color.amber
                      : color.mint,
              },
            ]}
          >
            <Icon
              name={key}
              size={19}
              tint={
                index === 1
                  ? color.navy
                  : index === 2
                    ? color.bronze
                    : color.accent
              }
            />
          </View>
          <Text style={[s.shortLabel, { textAlign: "center", fontSize: 12 }]}>
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
function DailyCare({
  session,
  go,
}: {
  session: PatientSession;
  go: ScreenProps["go"];
}) {
  const [items, setItems] = useState<
    Partial<Record<LibraryKind, { title: string; date: string; id: string }>>
  >({});
  useEffect(() => {
    const controller = new AbortController();
    const kinds = ["medications", "reports"] as const;
    let revision = 0;
    const refresh = () => {
      const current = ++revision;
      for (const kind of kinds)
        void session
          .records(kind, undefined, controller.signal)
          .then((page) => {
            if (!controller.signal.aborted && revision === current)
              setItems((prev) => ({ ...prev, [kind]: page.items[0] }));
          })
          .catch(() => undefined);
    };
    refresh();
    const off = session.onUpdate(refresh);
    return () => {
      controller.abort();
      off();
    };
  }, [session]);
  return (
    <View style={{ gap: 10, marginVertical: 10 }}>
      <Text style={typography.eyebrow}>YOUR DAILY CARE</Text>
      {(["medications", "reports", "bills"] as const).map((kind) => {
        const current = items[kind];
        return (
          <View key={kind} style={[s.card, { marginBottom: 0, padding: 14 }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => go(kind)}
              style={s.clinician}
            >
              <View
                style={[
                  s.iconTile,
                  {
                    backgroundColor:
                      kind === "medications"
                        ? color.lavender
                        : kind === "reports"
                          ? color.sky
                          : color.amber,
                  },
                ]}
              >
                <Icon
                  name={kind}
                  tint={
                    kind === "medications"
                      ? color.violet
                      : kind === "reports"
                        ? color.navy
                        : color.bronze
                  }
                />
              </View>
              <View style={s.flex}>
                <Text style={typography.label}>
                  {kind === "medications"
                    ? "Medicines"
                    : kind === "reports"
                      ? "Reports & results"
                      : "Bills & payments"}
                </Text>
                <Text style={typography.caption}>
                  {kind === "medications"
                    ? "View prescriptions and daily doses"
                    : kind === "reports"
                      ? "View or upload a report"
                      : "Invoices, balances and receipts"}
                </Text>
              </View>
              <Icon name="arrow" size={17} />
            </Pressable>
            {current && (
              <Pressable
                accessibilityRole="button"
                onPress={() => go(kind, current.id)}
                style={s.item}
              >
                <Text style={typography.caption}>
                  Latest · {clinicDate(current.date)}
                </Text>
                <Text numberOfLines={2} style={typography.label}>
                  {current.title}
                </Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}
function Notices({ session, exit }: Props) {
  const [enabled, setEnabled] = useState(false);
  const [selected, select] = useState<string>();
  const [rows, setRows] =
    useState<Awaited<ReturnType<PatientSession["notices"]>>>();
  const [detail, setDetail] =
    useState<Awaited<ReturnType<PatientSession["notice"]>>>();
  const [failed, fail] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    const task = selected
      ? session.notice(selected, signal)
      : session.notices(signal);
    task
      .then((result) => {
        if (signal.aborted) return;
        if (Array.isArray(result)) setRows(result);
        else setDetail(result);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof AuthError && [401, 403].includes(error.status))
          exit(false, "Please sign in again.");
        else fail(true);
      });
    return () => controller.abort();
  }, [enabled, selected, session, exit]);
  const reset = () => {
    fail(false);
    setDetail(undefined);
    select(undefined);
    setRows(undefined);
  };
  return (
    <View style={s.notice}>
      <View style={s.inline}>
        <Icon name="bell" />
        <Text style={s.name}>Hospital notices</Text>
      </View>
      {!enabled ? (
        <Text style={s.copy}>
          View general announcements from your hospital.
        </Text>
      ) : failed ? (
        <Text accessibilityRole="alert" style={s.error}>
          Notice unavailable. Close and try again.
        </Text>
      ) : selected ? (
        detail ? (
          <>
            <Text style={s.name}>{detail.title}</Text>
            <Text style={s.copy}>{detail.message}</Text>
          </>
        ) : (
          <ActivityIndicator />
        )
      ) : !rows ? (
        <ActivityIndicator />
      ) : rows.length ? (
        rows.map((row, index) => (
          <Action
            secondary
            key={row.id}
            label={"Notice " + (index + 1) + " · " + clinicDate(row.date)}
            onPress={() => select(row.id)}
          />
        ))
      ) : (
        <Text style={s.copy}>No announcements yet.</Text>
      )}
      {selected && <Action secondary label="All notices" onPress={reset} />}
      <Action
        secondary
        label={enabled ? "Close notices" : "Check notices"}
        onPress={() => {
          reset();
          setEnabled(!enabled);
        }}
      />
    </View>
  );
}
function Status({ visit }: { visit: Visit }) {
  const warm = visit.status === "PENDING";
  const cancelled = visit.status === "CANCELLED";
  return (
    <View style={[s.pill, warm && s.warm, cancelled && s.cancelled]}>
      <Text style={[s.badge, warm && s.brown, cancelled && s.cancelledText]}>
        {statusLabel[visit.status]}
      </Text>
    </View>
  );
}

function VisitCard({
  visit,
  featured,
  onPress,
}: {
  visit: Visit;
  featured: boolean;
  onPress: () => void;
}) {
  if (featured)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityHint="View appointment details"
        onPress={onPress}
        style={({ pressed }) => [s.card, s.hero, pressed && s.pressed]}
      >
        <View style={s.line}>
          <Text style={typography.eyebrow}>YOUR NEXT VISIT</Text>
          <Icon
            name={visit.type === "TELECONSULT" ? "video" : "upcoming"}
            size={19}
          />
        </View>
        <View style={[s.clinician, { marginVertical: 9 }]}>
          <View
            style={[
              s.avatar,
              {
                width: 52,
                height: 52,
                borderRadius: 15,
                backgroundColor: color.surface,
              },
            ]}
          >
            <Text style={typography.section}>{initials(doctor(visit))}</Text>
          </View>
          <View style={s.flex}>
            <Text style={s.name}>{doctor(visit)}</Text>
            <Text style={typography.caption}>
              {visit.department} · {visitType[visit.type]}
            </Text>
          </View>
        </View>
        <View style={s.inline}>
          <Icon name="upcoming" size={16} />
          <Text style={typography.label}>{clinicDate(visit.date)}</Text>
          <Icon name="clock" size={16} />
          <Text style={typography.label}>{clinicTime(visit.timeSlot)} IST</Text>
        </View>
        {visit.arrivalTime && visit.type === "IN_PERSON" && (
          <Text style={typography.caption}>
            Arrive by {clinicTime(visit.arrivalTime)}
          </Text>
        )}
        <View
          style={[
            s.line,
            {
              borderTopWidth: 1,
              borderColor: color.line,
              paddingTop: 12,
              marginTop: 8,
            },
          ]}
        >
          <Status visit={visit} />
          <View style={s.inline}>
            <Text style={s.link}>View details</Text>
            <Icon name="forward" size={16} />
          </View>
        </View>
      </Pressable>
    );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens appointment details"
      onPress={onPress}
      style={({ pressed }) => [s.card, pressed && s.pressed]}
    >
      <View style={s.line}>
        <View style={s.inline}>
          <Icon
            name={visit.type === "TELECONSULT" ? "video" : "upcoming"}
            size={18}
            tint={color.accent}
          />
          <Text style={s.category}>{visitType[visit.type]}</Text>
        </View>
        <Status visit={visit} />
      </View>
      <Text style={s.date}>{clinicDate(visit.date)}</Text>
      <Text style={s.time}>{slot(visit)} IST</Text>
      <View style={s.divider} />
      <View style={s.clinician}>
        <View style={s.avatar}>
          <Icon name="doctor" size={23} />
        </View>
        <View style={s.flex}>
          <Text style={s.name}>{doctor(visit)}</Text>
          <Text style={s.copy}>{visit.department}</Text>
        </View>
      </View>

      <View style={s.line}>
        <Text style={s.link}>View details</Text>
        <Icon name="arrow" size={18} tint={color.accent} />
      </View>
    </Pressable>
  );
}

function Detail({ visit }: { visit: VisitDetail }) {
  const cancelled = visit.status === "CANCELLED";
  const items = [
    ["Date", clinicDate(visit.date)],
    ["Time", slot(visit)],
    ["Visit type", visitType[visit.type]],
    ...(["CONFIRMED", "PENDING"].includes(visit.status)
      ? [
          [
            "Cancellation",
            visit.canRequestChange
              ? visit.changeState === "WAITING"
                ? "Waiting for reception"
                : visit.changeState === "DECLINED"
                  ? "Request declined"
                  : "Request a change below"
              : visit.cancellation === "PORTAL"
                ? "Contact reception about paid visit changes."
                : "Contact clinic reception.",
          ],
        ]
      : []),
    ...(!cancelled && visit.type === "IN_PERSON" && visit.arrivalTime
      ? [["Arrival time", clinicTime(visit.arrivalTime)]]
      : []),
    ...(!cancelled && visit.queueNumber
      ? [["Queue number", String(visit.queueNumber)]]
      : []),
  ];
  return (
    <View style={s.card}>
      <Status visit={visit} />
      <Text style={s.date}>{doctor(visit)}</Text>
      <Text style={s.copy}>{visit.department}</Text>
      {items.map(([label, value]) => (
        <View key={label} style={s.item}>
          <Text style={s.caption}>{label}</Text>
          <Text style={s.value}>{value}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  back: {
    minHeight: layout.target,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  titleBlock: { gap: 5 },
  refresh: {
    width: layout.target,
    height: layout.target,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.mint,
  },
  inline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  clinician: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    height: 44,
    width: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    backgroundColor: color.pale,
  },
  strip: {
    flexDirection: "row",
    backgroundColor: color.surface,
    borderWidth: 1,
    borderColor: color.line,
    borderRadius: layout.radius,
    overflow: "hidden",
    marginBottom: 10,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 3,
  },

  iconTile: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: color.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  shortLabel: { ...typography.label, fontSize: 14 },
  accountButton: {
    width: layout.target,
    height: layout.target,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.surface,
  },
  brandCaption: {
    fontSize: 12,
    color: color.muted,
    fontFamily: "DMSans_600SemiBold",
  },
  greeting: { gap: 5, marginTop: 6 },
  notice: {
    borderTopWidth: 1,
    borderColor: color.line,
    gap: 8,
    paddingTop: 20,
  },
  wrapTabs: { flexWrap: "wrap" },
  wideTab: { flex: undefined, flexBasis: "30%", flexGrow: 1 },
  frame: {
    backgroundColor: color.paper,
    flex: 1,
    width: "100%",
    maxWidth: layout.contentMax,
    alignSelf: "center",
  },
  header: {
    backgroundColor: color.surface,
    borderBottomWidth: 1,
    borderColor: color.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 8,
    minHeight: 64,
    flexWrap: "wrap",
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  brand: { fontFamily: "DMSans_700Bold", fontSize: 24, color: color.deep },
  cover: { flex: 1, justifyContent: "center", alignItems: "center", gap: 8 },
  page: { flexGrow: 1, paddingHorizontal: layout.gutter, paddingBottom: 16 },
  heading: { gap: 5, paddingTop: 14, paddingBottom: 16 },
  title: typography.title,
  caption: { fontSize: 15, lineHeight: 22, color: color.muted },
  card: {
    borderColor: color.line,
    borderWidth: 1,
    borderRadius: layout.radius,
    padding: 16,
    gap: 6,
    backgroundColor: color.surface,
    marginBottom: 14,
  },
  hero: {
    backgroundColor: color.pale,
    borderColor: color.line,
    padding: 16,
    overflow: "hidden",
  },
  line: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  pill: {
    borderRadius: 20,
    alignSelf: "flex-start",
    paddingHorizontal: 11,
    paddingVertical: 5,
    backgroundColor: color.mint,
  },
  badge: { fontSize: 13, fontFamily: "DMSans_700Bold", color: color.accent },
  warm: { backgroundColor: color.amber },
  brown: { color: color.bronze },
  cancelled: { backgroundColor: color.dangerWash },
  cancelledText: { color: color.danger },
  category: {
    fontSize: 14,
    fontFamily: "DMSans_600SemiBold",
    color: color.muted,
  },
  date: {
    color: color.deep,
    fontFamily: "DMSans_700Bold",
    fontSize: 21,
    marginTop: 8,
  },
  time: {
    fontSize: 17,
    fontFamily: "DMSans_600SemiBold",
    color: color.accent,
    fontVariant: ["tabular-nums"],
  },
  divider: { height: 1, backgroundColor: color.line, marginVertical: 8 },
  name: { fontSize: 19, color: color.ink, fontFamily: "DMSans_700Bold" },
  copy: { color: color.muted, fontSize: 16, lineHeight: 23 },
  link: { fontSize: 16, color: color.accent, fontFamily: "DMSans_700Bold" },

  item: {
    borderTopColor: color.line,
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 8,
    gap: 3,
  },
  value: { fontSize: 17, fontFamily: "DMSans_600SemiBold", color: color.ink },
  tabs: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopColor: color.line,
    borderTopWidth: 1,
    backgroundColor: color.surface,
    gap: 4,
  },
  tab: {
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    minHeight: 56,
    borderRadius: 16,
    paddingVertical: 7,
    gap: 4,
  },
  tabIcon: {
    height: 30,
    minWidth: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 15,
  },
  active: { backgroundColor: color.mint },
  tabLabel: {
    textAlign: "center",
    color: color.muted,
    fontSize: 11,
    fontFamily: "DMSans_600SemiBold",
  },
  selected: { color: color.accent },
  footer: { gap: 8, paddingBottom: 12 },
  error: { color: color.danger, fontSize: 16, lineHeight: 24 },
  pressed: { opacity: 0.72 },
  spinner: { marginVertical: 40 },
});
