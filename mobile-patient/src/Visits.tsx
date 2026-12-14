import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import type {
  LibraryKind,
  Visit,
  VisitDetail,
  VisitView,
} from "@healos/shared";
import { HealOSMark, Hospital } from "./Artwork";
import { BookVisit, Profile } from "./Care";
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
  { id: "home", label: "Home", path: "M3 10.5 12 3l9 7.5V21h-6v-7H9v7H3Z" },
  {
    id: "upcoming",
    label: "Upcoming",
    path: "M4 5h16v16H4ZM8 3v4m8-4v4M4 10h16m-12 5h3m3 0h2",
  },
  {
    id: "history",
    label: "History",
    path: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l4 2",
  },
  {
    id: "records",
    label: "Records",
    path: "M3 6h7l2 2h9v12H3ZM12 11v6m-3-3h6",
  },
] as const;
type Tab = "home" | VisitView;
type Props = {
  session: PatientSession;
  exit: (lock?: boolean, info?: string) => void;
};
type ScreenProps = Props & {
  tab: Tab;
  id?: string;
  open: (id: string) => void;
};

export function Visits({
  session,
  exit,
  covered,
}: Props & { covered: boolean }) {
  const [tool, setTool] = useState<"booking" | "profile">();
  const expire = useCallback(
    () => exit(false, "Session expired. Please sign in again."),
    [exit],
  );
  const [tab, setTab] = useState<Tab | "records">("home");
  const [kind, setKind] = useState<LibraryKind>("consultations");
  const [id, open] = useState<string>();
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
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
  }, [tab, id, tool]);
  if (covered)
    return (
      <View style={s.cover}>
        <HealOSMark />
        <Text style={s.brand}>HealOS</Text>
      </View>
    );
  return (
    <View style={s.frame}>
      <View style={s.header}>
        {id || tool ? (
          <Action
            secondary
            label="‹  Back"
            onPress={() => {
              open(undefined);
              setTool(undefined);
            }}
          />
        ) : (
          <View style={s.brandRow}>
            <HealOSMark />
            <Text style={s.brand}>HealOS</Text>
          </View>
        )}
        <Action secondary label="Sign out" onPress={() => exit()} />
      </View>
      {tool === "booking" ? (
        <BookVisit
          session={session}
          expire={expire}
          open={(value) => {
            setTool(undefined);
            open(value);
          }}
        />
      ) : tool === "profile" ? (
        <Profile session={session} expire={expire} />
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
          {!id && tab === "home" && (
            <View style={s.header}>
              <Action label="Book a visit" onPress={() => setTool("booking")} />
              <Action
                secondary
                label="My profile"
                onPress={() => setTool("profile")}
              />
            </View>
          )}
          <VisitContent
            key={id ?? tab}
            tab={tab}
            id={id}
            open={open}
            session={session}
            exit={exit}
          />
        </>
      )}
      {!id && !tool && (
        <View style={s.tabs} accessibilityRole="tablist">
          {tabs.map((item) => {
            const selected = tab === item.id;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={item.label}
                onPress={() => setTab(item.id)}
                style={({ pressed }) => [
                  s.tab,
                  selected && s.active,
                  pressed && s.pressed,
                ]}
              >
                <Svg
                  width={23}
                  height={23}
                  viewBox="0 0 24 24"
                  accessible={false}
                >
                  <Path
                    d={item.path}
                    stroke={selected ? "#12553F" : "#52695F"}
                    strokeWidth={1.9}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    fill="none"
                  />
                </Svg>
                <Text style={[s.tabLabel, selected && s.selected]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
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
function VisitContent({ tab, id, open, session, exit }: ScreenProps) {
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

  const home = tab === "home" && !id;
  const title = id
    ? "Visit details"
    : home
      ? "Your next visit"
      : tab === "history"
        ? "Visit history"
        : "Upcoming visits";
  const { visits, loading, cursor, error } = state;
  return (
    <FlatList<VisitDetail>
      style={s.flex}
      contentContainerStyle={s.page}
      data={visits}
      keyExtractor={(item) => item.id}
      initialNumToRender={6}
      maxToRenderPerBatch={6}
      windowSize={5}
      refreshing={loading === "refresh"}
      onRefresh={() => void load("refresh")}
      ListHeaderComponent={
        <View style={s.heading}>
          {home && (
            <View style={s.art}>
              <Hospital />
            </View>
          )}
          <Text accessibilityRole="header" style={s.title}>
            {title}
          </Text>
          <Text style={s.caption}>Clinic time · India (IST)</Text>
        </View>
      }
      renderItem={({ item }) =>
        id ? (
          <Detail visit={item} />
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
            color="#12553F"
            size="large"
          />
        ) : error ? undefined : (
          <View style={s.card}>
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
          ) : !loading ? (
            <Action
              secondary
              label="Refresh"
              onPress={() => void load("refresh")}
            />
          ) : null}
          {home && <Notices session={session} exit={exit} />}
        </View>
      }
    />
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
    <View style={s.card}>
      <Text style={s.name}>Hospital notices</Text>
      {!enabled ? (
        <Text style={s.copy}>
          Check the latest general announcements here. No phone notifications
          will be sent.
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
  const warm = visit.status === "PENDING" || visit.status === "CANCELLED";
  return (
    <View style={[s.pill, warm && s.warm]}>
      <Text style={[s.badge, warm && s.brown]}>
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens appointment details"
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        featured && s.hero,
        pressed && s.pressed,
      ]}
    >
      <View style={s.line}>
        <Text style={[s.category, featured && s.gold]}>
          {visitType[visit.type]}
        </Text>
        <Status visit={visit} />
      </View>
      <Text style={[s.date, featured && s.heroDate]}>
        {clinicDate(visit.date)}
      </Text>
      <Text style={[s.time, featured && s.white]}>{slot(visit)}</Text>
      <View style={[s.divider, featured && s.darkLine]} />
      <Text style={[s.name, featured && s.white]}>{doctor(visit)}</Text>
      <Text style={[s.copy, featured && s.light]}>{visit.department}</Text>
      {featured && visit.arrivalTime && visit.type === "IN_PERSON" && (
        <Text style={s.arrive}>Arrive by {clinicTime(visit.arrivalTime)}</Text>
      )}
      <View style={s.line}>
        <Text style={[s.link, featured && s.gold]}>View details</Text>
        <Text style={[s.arrow, featured && s.gold]} accessible={false}>
          ›
        </Text>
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
            visit.cancellation === "PORTAL"
              ? "Check the web portal within 30 minutes of booking."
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
  frame: { flex: 1, width: "100%", maxWidth: 620, alignSelf: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 4,
    flexWrap: "wrap",
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  brand: { fontWeight: "700", fontSize: 24, color: "#103F33" },
  cover: { flex: 1, justifyContent: "center", alignItems: "center", gap: 8 },
  page: { flexGrow: 1, paddingHorizontal: 20, paddingBottom: 16 },
  heading: { gap: 5, paddingTop: 18, paddingBottom: 20 },
  art: {
    width: "88%",
    aspectRatio: 320 / 166,
    alignSelf: "center",
    marginBottom: 8,
  },
  title: {
    fontSize: 31,
    fontWeight: "700",
    letterSpacing: -0.8,
    color: "#103F33",
  },
  caption: { fontSize: 15, lineHeight: 22, color: "#476256" },
  card: {
    borderColor: "#D8DFD4",
    borderWidth: 1,
    borderRadius: 22,
    padding: 20,
    gap: 6,
    backgroundColor: "#FFFEF9",
    marginBottom: 14,
  },
  hero: { backgroundColor: "#103F33", borderColor: "#103F33", padding: 22 },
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
    backgroundColor: "#DCECDD",
  },
  badge: { fontSize: 13, fontWeight: "700", color: "#17533B" },
  warm: { backgroundColor: "#F9EAC3" },
  brown: { color: "#69490D" },
  category: { fontSize: 14, fontWeight: "600", color: "#456357" },
  date: { color: "#103F33", fontWeight: "700", fontSize: 21, marginTop: 8 },
  heroDate: { color: "#FFFEF9", fontSize: 25 },
  time: { fontSize: 18, fontWeight: "500", color: "#175945" },
  white: { color: "#FFFEF9" },
  light: { color: "#DAEBDC" },
  gold: { color: "#F5D998" },
  divider: { height: 1, backgroundColor: "#DFE5DA", marginVertical: 8 },
  darkLine: { backgroundColor: "#417261" },
  name: { fontSize: 19, color: "#133C30", fontWeight: "700" },
  copy: { color: "#476256", fontSize: 16, lineHeight: 23 },
  arrive: { color: "#FFFEF9", fontSize: 16, marginTop: 6 },
  link: { fontSize: 16, color: "#12553F", fontWeight: "700", marginTop: 5 },
  arrow: { fontSize: 28, color: "#12553F" },
  item: {
    borderTopColor: "#DFE5DA",
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 8,
    gap: 3,
  },
  value: { fontSize: 17, fontWeight: "600", color: "#143F34" },
  tabs: {
    flexDirection: "row",
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopColor: "#D9E0D3",
    borderTopWidth: 1,
    backgroundColor: "#FFFEF9",
    gap: 4,
  },
  tab: {
    alignItems: "center",
    justifyContent: "center",
    flex: 1,
    minHeight: 58,
    borderRadius: 16,
    paddingVertical: 7,
    gap: 4,
  },
  active: { backgroundColor: "#E1EFDF" },
  tabLabel: {
    textAlign: "center",
    color: "#52695F",
    fontSize: 13,
    fontWeight: "600",
  },
  selected: { color: "#12553F" },
  footer: { gap: 8, paddingBottom: 12 },
  error: { color: "#952E23", fontSize: 16, lineHeight: 24 },
  pressed: { opacity: 0.72 },
  spinner: { marginVertical: 40 },
});
