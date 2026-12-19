import { canUseGoogle, chooseGoogleAccount } from "./google";
import { PatientAlerts } from "./PatientAlerts";
import { useState, useEffect, useRef } from "react";
import {
  Alert,
  ActivityIndicator,
  Text,
  View,
  StyleSheet,
  Pressable,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from "react-native";
import Constants from "expo-constants";
import { bloodGroups, chartChange, type Chart } from "@healos/shared";
import { Action, Field } from "./Form";
import { FeedbackSettings } from "./FeedbackSettings";
import { feedback } from "./feedback";
import { apiOrigin, AuthError, type PatientSession } from "./session";
import { Reveal } from "./Motion";
import { color, typography, layout } from "./theme";
import { Assistant } from "./HealthOverview";
import { HealOSMark } from "./Artwork";

function draft(p: Chart) {
  return {
    dob: p.dob ?? "",
    bloodGroup: p.bloodGroup ?? "",
    gender: p.gender ?? "",
    height: String(p.height ?? ""),
    heightUnit: p.heightUnit ?? "cm",
    weight: String(p.weight ?? ""),
    address: p.address ?? "",
    medicalHistory: p.medicalHistory ?? "",
    bio: p.bio ?? "",
    allergies: p.allergies?.join(", ") ?? "",
    emergencyContactName: p.emergencyContactName ?? "",
    emergencyPhone: p.emergencyPhone ?? "",
  };
}
type Draft = ReturnType<typeof draft>;
function Edit({
  profile,
  session,
  done,
  cancel,
  reload,
  expire,
}: {
  profile: Chart;
  session: PatientSession;
  done: (p: Chart) => void;
  cancel: () => void;
  reload: () => void;
  expire: () => void;
}) {
  const [form, set] = useState(() => draft(profile));
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [stale, setStale] = useState(false);
  function update(key: keyof Draft, value: string) {
    set((p) => ({ ...p, [key]: value }));
    fail("");
  }
  function field(
    key: keyof Draft,
    label: string,
    maxLength = 100,
    placeholder?: string,
  ) {
    const numeric = key === "weight" || key === "height";
    return (
      <Field
        label={label}
        value={form[key]}
        onChangeText={(v) => update(key, v)}
        editable={!busy && !stale}
        placeholder={placeholder}
        multiline={maxLength > 150}
        maxLength={maxLength}
        keyboardType={
          numeric
            ? "decimal-pad"
            : key === "emergencyPhone"
              ? "phone-pad"
              : "default"
        }
      />
    );
  }
  function choice(
    key: "gender" | "bloodGroup" | "heightUnit",
    label: string,
    values: readonly string[],
  ) {
    return (
      <View style={s.stack}>
        <Text style={typography.label}>{label}</Text>
        <View style={s.row}>
          {values.map((v) => {
            const active = form[key] === v;
            return (
              <Pressable
                key={v}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                disabled={busy || stale}
                style={[s.choice, active && s.selected]}
                onPress={() => {
                  void feedback("select");
                  update(key, active && key !== "heightUnit" ? "" : v);
                }}
              >
                <Text style={[typography.label, active && s.white]}>
                  {key === "gender" ? v[0] + v.slice(1).toLowerCase() : v}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }
  async function save() {
    const { height, weight, emergencyContactName, emergencyPhone } = form;
    if (
      [height, weight].some((v) => v && !/^\d{1,3}(?:[.,]\d{1,2})?$/.test(v))
    ) {
      fail("Use positive numbers with up to two decimal places.");
      return;
    }
    const value = chartChange.safeParse({
      version: profile.version,
      details: {
        ...form,
        gender: form.gender || null,
        bloodGroup: form.bloodGroup || null,
        height: height ? Number(height.replace(",", ".")) : null,
        weight: weight ? Number(weight.replace(",", ".")) : null,
        emergencyPhone: emergencyPhone.replace(/[\s()-]/g, "") || undefined,
        emergencyContactName: emergencyContactName.trim() || undefined,
        allergies: form.allergies
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
      },
    });
    if (!value.success) {
      const issue = value.error.issues[0];
      fail(
        issue?.code === "custom"
          ? issue.message
          : "Check the value for " + (issue?.path[1] ?? "your profile") + ".",
      );
      return;
    }
    setBusy(true);
    try {
      const result = await session.changeChart(value.data);
      void feedback("success", true);
      done(result);
    } catch (e) {
      if (e instanceof AuthError && e.status === 401) return expire();
      setStale(true);
      fail("Reload to confirm your latest profile before editing again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Reveal style={s.stack}>
      {field("dob", "Date of birth", 10, "YYYY-MM-DD")}
      {choice("gender", "Gender", ["FEMALE", "MALE", "OTHER"])}
      {choice("bloodGroup", "Blood group", bloodGroups)}
      {choice("heightUnit", "Height unit", ["cm", "ft"])}
      {field("height", "Height (" + form.heightUnit + ")", 6)}
      {field("weight", "Weight (kg)", 6)}
      {field("allergies", "Allergies, separated by commas", 1000)}
      {field("medicalHistory", "Medical history", 4000)}
      {field("address", "Address", 500)}
      {field("bio", "About me", 1000, "Write a few words to start a draft")}
      {form.bio.trim().length >= 2 &&
        form.bio.trim().length <= 600 &&
        !busy && (
          <Assistant
            key={form.bio}
            session={session}
            input={{ kind: "bio", keywords: form.bio, consent: true }}
            apply={(text) => update("bio", text.slice(0, 1000))}
          />
        )}
      <Text style={typography.section}>Emergency contact</Text>
      {field("emergencyContactName", "Contact name")}
      {field("emergencyPhone", "Contact phone", 24)}
      {!!error && (
        <Text style={s.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {stale ? (
        <Action label="Reload profile" onPress={reload} />
      ) : (
        <Action
          label="Save changes"
          icon="ok"
          busy={busy}
          onPress={() => void save()}
        />
      )}
      <Action label="Cancel" secondary disabled={busy} onPress={cancel} />
    </Reveal>
  );
}

function Details({
  title,
  rows,
}: {
  title: string;
  rows: [string, string | undefined][];
}) {
  return (
    <View style={s.card}>
      <Text style={typography.section}>{title}</Text>
      {rows.map(([key, value]) => (
        <View key={key} style={s.line}>
          <Text style={typography.caption}>{key}</Text>
          <Text style={typography.body}>{value || "Not provided"}</Text>
        </View>
      ))}
    </View>
  );
}
export function Profile({
  session,
  expire,
  signOut,
  onEditing,
}: {
  onEditing: (value: boolean) => void;
  session: PatientSession;
  expire: () => void;
  signOut: () => void;
}) {
  const [linking, setLinking] = useState(false);
  const [linked, setLinked] = useState(false);
  const [profile, set] = useState<Chart>();
  const [failed, fail] = useState(false);
  const [card, setCard] = useState<string>();
  const [showing, show] = useState(false);
  const [editing, edit] = useState(false);
  const [saved, confirm] = useState(false);
  const [attempt, retry] = useState(0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    const controller = new AbortController();
    void session
      .chart(controller.signal)
      .then((p) => {
        if (!controller.signal.aborted) set(p);
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof AuthError && e.status === 401) expire();
        else fail(true);
      });
    return () => controller.abort();
  }, [attempt, session, expire]);
  useEffect(() => {
    onEditing(editing);
    return () => onEditing(false);
  }, [editing, onEditing]);
  function mode(next: boolean) {
    setCard(undefined);
    edit(next);
    confirm(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }
  function reload() {
    mode(false);
    set(undefined);
    fail(false);
    retry((n) => n + 1);
  }
  const p = profile;
  const metres = p?.height
    ? p.height * (p.heightUnit === "ft" ? 0.3048 : 0.01)
    : undefined;
  return (
    <KeyboardAvoidingView
      style={s.fill}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={s.page}
      >
        <Text style={typography.eyebrow}>ACCOUNT & SECURITY</Text>
        <Text style={typography.title}>
          {editing ? "Edit profile" : "Your profile"}
        </Text>
        {failed ? (
          <Action label="Retry loading profile" onPress={reload} />
        ) : !p ? (
          <ActivityIndicator />
        ) : editing ? (
          <Edit
            profile={p}
            session={session}
            expire={expire}
            reload={reload}
            cancel={() => mode(false)}
            done={(result) => {
              set(result);
              mode(false);
              confirm(true);
            }}
          />
        ) : (
          <>
            <Reveal style={s.hero}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 14 }}
              >
                <View style={s.initials}>
                  <Text style={typography.section}>
                    {p.name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((word) => word.charAt(0))
                      .join("")
                      .toUpperCase()}
                  </Text>
                </View>
                <View style={s.fill}>
                  <Text style={typography.section}>{p.name}</Text>
                  <Text style={typography.caption}>Patient</Text>
                </View>
              </View>
              <Text style={typography.body}>{p.email}</Text>
              {!!p.phone && <Text style={typography.body}>{p.phone}</Text>}
              {!!p.bio && <Text style={typography.body}>{p.bio}</Text>}
            </Reveal>
            <Action
              secondary
              icon="profile"
              busy={showing}
              label={card ? "Hide patient card" : "Show digital patient card"}
              onPress={async () => {
                if (card) {
                  setCard(undefined);
                  return;
                }
                show(true);
                try {
                  const account = await session.me();
                  setCard(account.id);
                } catch (e) {
                  if (e instanceof AuthError && e.status === 401) expire();
                  else
                    Alert.alert(
                      "Couldn’t load your patient card",
                      "Try again when connected.",
                    );
                } finally {
                  show(false);
                }
              }}
            />
            {card && (
              <Reveal
                style={{
                  backgroundColor: color.deep,
                  borderRadius: layout.panelRadius,
                  padding: 20,
                  gap: 8,
                }}
              >
                <Text style={[typography.eyebrow, { color: color.mint }]}>
                  HEALOS · PATIENT CARD
                </Text>
                <Text style={[typography.section, s.white]}>{p.name}</Text>
                <Text style={[typography.caption, { color: color.light }]}>
                  HealOS account ID
                </Text>
                <Text style={[typography.label, s.white]}>{card}</Text>
                {p.dob && (
                  <Text style={[typography.body, s.white]}>
                    Date of birth · {p.dob}
                  </Text>
                )}
              </Reveal>
            )}
            {saved && (
              <Text accessibilityLiveRegion="polite" style={typography.label}>
                Profile updated
              </Text>
            )}
            <Action
              label="Edit profile"
              icon="edit"
              onPress={() => mode(true)}
            />
            <Details
              title="Health details"
              rows={[
                ["Date of birth", p.dob],
                [
                  "Gender",
                  p.gender && p.gender[0] + p.gender.slice(1).toLowerCase(),
                ],
                ["Blood group", p.bloodGroup],
                [
                  "Height",
                  p.height
                    ? p.height + " " + (p.heightUnit ?? "cm")
                    : undefined,
                ],
                ["Weight", p.weight ? p.weight + " kg" : undefined],
                [
                  "BMI",
                  metres && p.weight
                    ? (p.weight / metres ** 2).toFixed(1)
                    : undefined,
                ],
                ["Allergies", p.allergies?.join(", ")],
                ["Medical history", p.medicalHistory],
              ]}
            />
            <Details
              title="Contact details"
              rows={[
                ["Address", p.address],
                ["Emergency contact", p.emergencyContactName],
                ["Emergency phone", p.emergencyPhone],
              ]}
            />
          </>
        )}
        {!editing && (
          <>
            {canUseGoogle &&
              p &&
              (linked ? (
                <Text style={typography.body} accessibilityLiveRegion="polite">
                  Google sign-in linked.
                </Text>
              ) : (
                <Action
                  secondary
                  label="Link Google sign-in"
                  busy={linking}
                  onPress={async () => {
                    setLinking(true);
                    try {
                      setLinked(await session.linkGoogle(chooseGoogleAccount));
                    } catch {
                      Alert.alert(
                        "Couldn’t link Google",
                        "Choose the Google account with the same email as this patient profile.",
                      );
                    } finally {
                      setLinking(false);
                    }
                  }}
                />
              ))}
            <PatientAlerts session={session} />
            <FeedbackSettings />
            <View style={s.card}>
              <View style={s.row}>
                <HealOSMark />
                <Text style={typography.label}>
                  HealOS Patient · {Constants.expoConfig?.version}
                </Text>
              </View>
              {(["privacy", "terms"] as const).map((page) => (
                <Action
                  key={page}
                  label={
                    page === "privacy"
                      ? "Privacy and account deletion"
                      : "Terms of service"
                  }
                  secondary
                  onPress={() => {
                    const origin =
                      apiOrigin(process.env.EXPO_PUBLIC_PORTAL_ORIGIN, false) ??
                      "https://healos-theta.vercel.app";
                    void Linking.openURL(origin + "/" + page).catch(() =>
                      Alert.alert(
                        "Couldn’t open this page",
                        origin + "/" + page,
                      ),
                    );
                  }}
                />
              ))}
              <Action
                label="Developed by Zuhaib Rashid"
                icon="info"
                secondary
                onPress={() =>
                  void Linking.openURL("https://zuhaibrashid.com").catch(() =>
                    Alert.alert("Couldn’t open the developer website"),
                  )
                }
              />
            </View>
          </>
        )}
        {!editing && (
          <Action
            secondary
            tone="danger"
            label="Sign out"
            icon="signOut"
            onPress={signOut}
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: layout.gutter, gap: 18, paddingBottom: 44 },
  stack: { gap: 14 },
  row: { flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" },
  card: {
    borderRadius: 22,
    backgroundColor: color.surface,
    padding: 18,
    gap: 12,
  },
  line: { gap: 3, paddingTop: 10, borderTopWidth: 1, borderColor: color.line },
  hero: {
    borderColor: color.line,
    borderWidth: 1,
    backgroundColor: color.surface,
    borderRadius: layout.panelRadius,
    padding: 22,
    gap: 6,
  },
  initials: {
    backgroundColor: color.mint,
    borderRadius: 30,
    height: 60,
    width: 60,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  choice: {
    borderWidth: 1,
    borderColor: color.line,
    minHeight: 48,
    minWidth: 50,
    paddingHorizontal: 13,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: color.surface,
    borderRadius: 15,
  },
  selected: { backgroundColor: color.accent },
  white: { color: color.inverse },
  error: { ...typography.body, color: color.danger },
});
