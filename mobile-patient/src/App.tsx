import { ReleaseGuard } from "./ReleaseGuard";
import { canUseGoogle, chooseGoogleAccount } from "./google";
import { useFonts } from "expo-font";
import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import * as SplashScreen from "expo-splash-screen";
import { clearInterruptedExports } from "./Documents";
import { clearReminder } from "./VisitTools";
import { Reveal } from "./Motion";
import { color, layout, typography } from "./theme";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import {
  AppState,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { usePreventScreenCapture } from "expo-screen-capture";
import {
  patientEmail,
  patientLogin,
  patientRegistration,
  patientVerification,
  patientRecovery,
  patientOnboarding,
  type MobileIdentity,
} from "@healos/shared";
import { HealOSMark, Icon, Hospital } from "./Artwork";
import { Action, Field } from "./Form";
import { Visits } from "./Visits";
import { apiOrigin, AuthError, PatientSession } from "./session";
import { savedSession, vault, verifyDevice } from "./device";
import { checkHealth } from "./health";

const origin = apiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN, __DEV__);
const idleLimit = 5 * 60_000;

const screens = {
  login: [
    "Welcome to HealOS",
    "Your appointments, records and care team in one place.",
    "Sign in with email",
  ],
  register: [
    "Create an account",
    "We’ll send a verification code to your email.",
    "Send verification code",
  ],
  verify: [
    "Check your email",
    "Enter the six-digit verification code. It expires in 10 minutes.",
    "Verify email",
  ],
  forgot: [
    "Reset your password",
    "Enter the email you use to sign in.",
    "Request reset code",
  ],
  reset: [
    "Choose a new password",
    "If an account exists, a six-digit reset code has been sent. It expires in 10 minutes.",
    "Change password",
  ],
  onboard: [
    "Your patient profile",
    "Enter your date of birth. You can also add an emergency contact.",
    "Save profile",
  ],
  locked: [
    "Welcome back",
    "Use your fingerprint, face or device passcode to open your private health records.",
    "Unlock HealOS",
  ],
  help: [
    "Check connection",
    "Check whether your hospital’s HealOS server is available. No patient details are sent.",
    "Check connection",
  ],
} as const;
type Screen = keyof typeof screens | "ready";
const passwordHint =
  "Use at least 8 characters, including uppercase and lowercase letters, a number and a symbol. Maximum 72 bytes.";

function messageFor(error: unknown, screen: Screen) {
  if (!(error instanceof AuthError))
    return "We couldn’t finish that request. Please try again.";
  switch (error.status) {
    case 0:
      return __DEV__ && origin?.startsWith("http:")
        ? origin === "http://127.0.0.1:5001" && Platform.OS === "android"
          ? "Can’t reach Express. Connect wireless debugging or USB, then run npm run mobile:connect on your computer."
          : "Can’t reach Express. Check that your local server is running on port 5001."
        : "Can’t reach HealOS. Check your connection and try again.";
    case 400:
      return screen === "reset" || screen === "verify"
        ? "Invalid or expired code. Request a new code."
        : "Please check the information you entered.";
    case 401:
      return screen === "login"
        ? "Check your email and password."
        : "Your session expired. Please sign in again.";
    case 403:
      return "Please use a verified patient account.";
    case 409:
      return "Couldn’t create this account. Try signing in or resetting your password.";
    case 429:
      return "Too many attempts. Wait a few minutes and try again.";
    case 503:
      return "Mobile access is temporarily unavailable. Try again later or use the web portal.";
    case 507:
      return "Couldn’t save this session securely. Sign in without remembering this device.";
    default:
      return "The service is unavailable. Please try again later.";
  }
}

function PatientApp() {
  usePreventScreenCapture();
  const [session] = useState(() => new PatientSession(origin, vault));
  const [screen, setScreen] = useState<Screen>("login");
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });
  const [starting, setStarting] = useState(true);
  const [covered, setCovered] = useState(
    AppState.currentState === "background",
  );
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [contact, setContact] = useState("");
  const [phone, setPhone] = useState("");
  const [remember, setRemember] = useState(false);
  const lastAction = useRef(0);
  const activity = useCallback(() => {
    lastAction.current = Date.now();
  }, []);
  const operation = useRef(0);
  const working = useRef(false);
  const prompted = useRef(false);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const authenticated = screen === "ready" || screen === "onboard";

  const go = useCallback((next: Screen, info = "") => {
    setScreen(next);
    setNotice(info);
    setError("");
    setCode("");
    setPassword("");
    setName("");
    setDob("");
    setPhone("");
    setContact("");
    if (next !== "verify" && next !== "reset" && next !== "forgot") {
      setEmail("");
      setRemember(false);
    }
    lastAction.current = Date.now();
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, []);

  const exit = useCallback(
    (lock = false, info = "") => {
      operation.current++;
      working.current = false;
      setBusy(false);
      if (lock && session.lock()) {
        go("locked");
        return;
      }
      clearInterruptedExports();
      void clearReminder().catch(() => undefined);
      go("login", info);
      void session
        .logout()
        .catch(() =>
          setError(
            "Couldn’t remove saved access. Please clear the app’s data before sharing this device.",
          ),
        );
    },
    [go, session],
  );

  useEffect(() => {
    lastAction.current = Date.now();
    let active = true;
    clearInterruptedExports();
    savedSession()
      .then((saved) => {
        if (active && saved) go("locked");
      })
      .catch(() => {
        if (active)
          setError("Secure storage is unavailable. Use a one-time sign-in.");
      })
      .finally(() => {
        if (active) setStarting(false);
      });
    return () => {
      active = false;
    };
  }, [go]);

  useEffect(() => {
    function checkIdle() {
      if (Date.now() - lastAction.current < idleLimit) return false;
      if (authenticated) exit(true, "Session timed out. Sign in again.");
      else if (screen !== "locked" && !working.current) go("login");
      return true;
    }
    const timer = setInterval(checkIdle, 15_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        setCovered(true);
        if (
          state === "background" &&
          authenticated &&
          !working.current &&
          !session.isNativeCheckoutOpen() &&
          !session.isNativePickerOpen() &&
          session.lock()
        ) {
          operation.current++;
          go("locked");
        }
        return;
      }
      if (!checkIdle() && screen === "onboard" && !working.current) {
        const id = operation.current;
        void session
          .me()
          .then((user) => {
            if (
              id === operation.current &&
              user.role === "PATIENT" &&
              user.profileComplete &&
              screen === "onboard"
            )
              go("ready");
          })
          .catch((reason) => {
            if (id === operation.current)
              exit(
                !(reason instanceof AuthError && reason.status === 401),
                "Please sign in again.",
              );
          });
      }
      setCovered(false);
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [authenticated, screen, session, exit, go]);

  function enter(user: MobileIdentity) {
    go(user.role === "PATIENT" && user.profileComplete ? "ready" : "onboard");
  }

  async function submit(resend = false, google = false) {
    if (screen === "locked") prompted.current = true;
    if (working.current) return;
    if (screen === "ready") return;
    if (!origin) {
      setError("This app needs a valid HTTPS server address.");
      return;
    }
    const id = ++operation.current;
    working.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    lastAction.current = Date.now();
    try {
      if (screen === "help") {
        const live = await checkHealth(
          origin + "/health",
          new AbortController(),
        );
        if (id === operation.current) {
          if (live) setNotice("The HealOS server responded.");
          else setError(messageFor(new AuthError(0), screen));
        }
        return;
      }
      if (screen === "locked") {
        if (!(await verifyDevice())) {
          setError("Try again or sign in with your account password.");
          return;
        }
        if (id !== operation.current) return;
        const user = await session.unlock();
        if (id === operation.current) enter(user);
        return;
      }
      if (screen === "onboard") {
        const details = patientOnboarding.safeParse({
          dob: dob.trim(),
          emergencyContactName: contact.trim() || undefined,
          emergencyPhone: phone.replace(/[\s()-]/g, "") || undefined,
        });
        if (!details.success) {
          setError(
            "Check your birth date (YYYY-MM-DD). For an emergency contact, enter both a name and a phone number of 7–15 digits, or leave both blank.",
          );
          return;
        }
        const user = await session.onboard(details.data);
        if (id === operation.current) enter(user);
        return;
      }
      if (google && screen === "login") {
        if (remember && !(await verifyDevice())) {
          setError("Approve device unlock or turn off remembered sign-in.");
          return;
        }
        const idToken = await chooseGoogleAccount();
        if (!idToken || id !== operation.current) return;
        const user = await session.signIn("google", { idToken }, remember);
        if (id === operation.current) enter(user);
        return;
      }
      const address = patientEmail.safeParse(email);
      if (!address.success) {
        setError("Enter a valid email address.");
        return;
      }
      const identifier = { email: address.data };
      if (screen === "forgot" || resend) {
        await session.send(
          screen === "verify" ? "resend-otp" : "forgot-password",
          identifier,
        );
        if (id === operation.current)
          go(
            screen === "verify" ? "verify" : "reset",
            resend ? "Check your inbox for a new code." : "",
          );
        return;
      }
      if (screen === "register") {
        const registration = patientRegistration.safeParse({
          ...identifier,
          name,
          password,
        });
        if (!registration.success) {
          setError(
            name.trim().length < 2 || name.trim().length > 100
              ? "Enter your full name."
              : passwordHint,
          );
          return;
        }
        await session.send("register", registration.data);
        if (id === operation.current) go("verify");
        return;
      }
      if (screen === "reset") {
        const reset = patientRecovery.safeParse({
          ...identifier,
          otp: code,
          password,
        });
        if (!reset.success) {
          setError(code.length !== 6 ? "Enter all six digits." : passwordHint);
          return;
        }
        await session.send("reset-password", reset.data);
        if (id === operation.current)
          go("login", "Password changed. Sign in with your new password.");
        return;
      }
      const request =
        screen === "login"
          ? patientLogin.safeParse({ ...identifier, password })
          : patientVerification.safeParse({ ...identifier, otp: code });
      if (!request.success) {
        setError(
          screen === "login" ? "Enter your password." : "Enter all six digits.",
        );
        return;
      }
      if (remember && !(await verifyDevice())) {
        setError("Approve device unlock or turn off remembered sign-in.");
        return;
      }
      if (id !== operation.current) return;
      const user = await session.signIn(
        screen === "login" ? "login" : "verify-otp",
        request.data,
        remember,
      );
      if (id === operation.current) enter(user);
    } catch (err) {
      if (id !== operation.current) return;
      if (err instanceof AuthError && err.verification && screen === "login") {
        go("verify");
        return;
      }
      if (
        err instanceof AuthError &&
        (err.status === 401 || err.status === 507) &&
        (authenticated || screen === "locked")
      ) {
        exit(false, messageFor(err, screen));
        return;
      }
      if (google && err instanceof AuthError && err.status === 409)
        setError(
          "Sign in or register with email first. Then link Google under My profile.",
        );
      else if (google && (!(err instanceof AuthError) || err.status === 401))
        setError("Couldn’t verify Google sign-in. Try again or use email.");
      else setError(messageFor(err, screen));
    } finally {
      if (id === operation.current) {
        working.current = false;
        setBusy(false);
      }
    }
  }

  const ready = !starting && (fontsLoaded || Boolean(fontError));
  useEffect(() => {
    if (ready) SplashScreen.hide();
  }, [ready]);
  // A fresh lock gets one prompt. Cancelling or backgrounding the native sheet must not reopen it.
  const promptUnlock = useEffectEvent(() => {
    void submit();
  });
  useEffect(() => {
    if (screen !== "locked") {
      prompted.current = false;
      return;
    }
    if (!ready || covered || prompted.current) return;
    const timer = setTimeout(() => {
      if (!prompted.current) promptUnlock();
    }, 280);
    return () => clearTimeout(timer);
  }, [screen, covered, ready]);
  if (!ready)
    return (
      <View style={styles.launch}>
        <HealOSMark />
        <Text style={styles.launchName}>HealOS Patient</Text>
      </View>
    );
  if (screen === "ready") {
    return (
      <SafeAreaView style={styles.screen} onTouchStart={activity}>
        <StatusBar barStyle="dark-content" />
        <Visits
          activity={activity}
          session={session}
          exit={exit}
          covered={covered}
        />
      </SafeAreaView>
    );
  }
  const [heading, description, action] = screens[screen];
  const hasPassword =
    screen === "login" || screen === "register" || screen === "reset";
  const hasCode = screen === "verify" || screen === "reset";
  return (
    <SafeAreaView style={styles.screen} onTouchStart={activity}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.page}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <View style={styles.header}>
            <View style={styles.brandMark}>
              <HealOSMark />
            </View>
            <View style={styles.brandLabels}>
              <Text style={styles.brand}>
                HealOS<Text style={{ color: color.ochre }}>.</Text>
              </Text>
              <Text style={styles.label}>
                {process.env.EXPO_PUBLIC_PRIVATE_TEST === "1"
                  ? "Private test · Synthetic data only"
                  : "Patient portal"}
              </Text>
            </View>
          </View>
          {
            <Reveal style={styles.body} key={screen}>
              <View style={styles.authIntro}>
                {screen === "login" ? (
                  <>
                    <View style={{ height: 98, width: "100%" }}>
                      <Hospital />
                    </View>
                    <Text style={styles.heading} accessibilityRole="header">
                      {heading}
                    </Text>
                  </>
                ) : (
                  <>
                    <View style={styles.authIcon}>
                      <Icon
                        name={
                          screen === "help"
                            ? "refresh"
                            : screen === "locked"
                              ? "fingerprint"
                              : "profile"
                        }
                        size={screen === "locked" ? 40 : 25}
                      />
                    </View>
                    <Text accessibilityRole="header" style={styles.heading}>
                      {heading}
                    </Text>
                  </>
                )}
                <Text style={styles.description}>{description}</Text>
              </View>
              {(screen === "login" || screen === "verify") && (
                <View
                  style={[
                    styles.row,
                    {
                      backgroundColor: color.pale,
                      padding: 12,
                      borderRadius: layout.radius,
                    },
                  ]}
                >
                  <Text style={[styles.small, styles.flex]}>
                    <Text style={styles.bold}>Use device unlock next time</Text>
                    {"\n"}Only on your own phone.
                  </Text>
                  <Switch
                    accessibilityLabel="Remember me with device unlock"
                    value={remember}
                    onValueChange={setRemember}
                    disabled={busy}
                    trackColor={{ true: color.accent }}
                  />
                </View>
              )}
              {screen === "login" && canUseGoogle && (
                <>
                  <Action
                    secondary
                    disabled={busy}
                    label="Continue with Google"
                    onPress={() => void submit(false, true)}
                  />
                  <View style={styles.row}>
                    <View style={styles.rule} />
                    <Text style={typography.caption}>or use email</Text>
                    <View style={styles.rule} />
                  </View>
                </>
              )}
              <View style={styles.fields} key={screen}>
                {screen === "register" && (
                  <Field
                    label="Full name"
                    value={name}
                    onChangeText={setName}
                    autoCapitalize="words"
                    autoComplete="name"
                    maxLength={100}
                  />
                )}
                {(screen === "login" ||
                  screen === "register" ||
                  screen === "forgot") && (
                  <Field
                    label="Email address"
                    keyboardType="email-address"
                    autoComplete="email"
                    value={email}
                    onChangeText={setEmail}
                    maxLength={254}
                  />
                )}
                {hasCode && (
                  <Field
                    label="Email code"
                    keyboardType="number-pad"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={code}
                    onChangeText={(s) => setCode(s.replace(/\D/g, ""))}
                  />
                )}
                {hasPassword && (
                  <Field
                    label={screen === "reset" ? "New password" : "Password"}
                    secureTextEntry
                    autoComplete={
                      screen === "login" ? "current-password" : "new-password"
                    }
                    value={password}
                    onChangeText={setPassword}
                  />
                )}
                {hasPassword && screen !== "login" && (
                  <Text style={styles.small}>{passwordHint}</Text>
                )}
                {screen === "onboard" && (
                  <>
                    <Field
                      label="Date of birth"
                      placeholder="YYYY-MM-DD"
                      keyboardType="number-pad"
                      value={dob}
                      onChangeText={(s) =>
                        setDob(
                          s
                            .replace(/\D/g, "")
                            .slice(0, 8)
                            .replace(/^(\d{4})(\d+)/, "$1-$2")
                            .replace(/^(\d{4}-\d{2})(\d+)/, "$1-$2"),
                        )
                      }
                    />
                    <Field
                      label="Emergency contact name (optional)"
                      value={contact}
                      autoCapitalize="words"
                      maxLength={100}
                      onChangeText={setContact}
                    />
                    <Field
                      label="Emergency phone (optional)"
                      value={phone}
                      keyboardType="phone-pad"
                      onChangeText={setPhone}
                      maxLength={24}
                    />
                  </>
                )}
              </View>
              {Boolean(error) && (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="assertive"
                  style={styles.error}
                >
                  {error}
                </Text>
              )}
              {Boolean(notice) && (
                <Text accessibilityLiveRegion="polite" style={styles.notice}>
                  {notice}
                </Text>
              )}
              <Action
                icon={screen === "locked" ? "fingerprint" : undefined}
                label={action}
                busy={busy}
                onPress={() => void submit()}
              />
              {hasCode && (
                <Action
                  secondary
                  disabled={busy}
                  label="Send a new code"
                  onPress={() => void submit(true)}
                />
              )}
              {screen === "login" ? (
                <>
                  <View style={styles.row}>
                    <Action
                      secondary
                      disabled={busy}
                      label="Register"
                      onPress={() => go("register")}
                    />
                    <Action
                      secondary
                      disabled={busy}
                      label="Reset password"
                      onPress={() => go("forgot")}
                    />
                  </View>
                  <Action
                    secondary
                    disabled={busy}
                    label="Check connection"
                    onPress={() => go("help")}
                  />
                </>
              ) : (
                <Action
                  secondary
                  disabled={busy}
                  label={
                    screen === "locked"
                      ? "Sign in with password or another account"
                      : authenticated
                        ? "Sign out"
                        : "Back to sign in"
                  }
                  onPress={() =>
                    authenticated || screen === "locked" ? exit() : go("login")
                  }
                />
              )}
            </Reveal>
          }
        </ScrollView>
      </KeyboardAvoidingView>
      {covered && (
        <View style={styles.cover} accessibilityViewIsModal>
          <HealOSMark />
          <Text style={styles.brand}>HealOS</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <ReleaseGuard origin={origin}>
        <PatientApp />
      </ReleaseGuard>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  launch: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.paper,
    gap: 14,
  },
  launchName: { fontSize: 25, color: color.deep, fontWeight: "700" },
  screen: { flex: 1, backgroundColor: color.paper },
  cover: {
    ...StyleSheet.absoluteFill,
    backgroundColor: color.paper,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  page: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 510,
    alignSelf: "center",
    paddingHorizontal: layout.gutter,
    paddingVertical: 18,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexWrap: "wrap",
  },
  brand: {
    fontSize: 24,
    fontFamily: "DMSans_700Bold",
    color: color.deep,
    letterSpacing: -0.6,
  },
  label: typography.caption,
  brandMark: {
    width: 46,
    height: 46,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.mint,
  },
  brandLabels: { minWidth: 0, flex: 1 },
  body: { paddingTop: 18, paddingBottom: 24, gap: 12 },
  rule: { flex: 1, height: 1, backgroundColor: color.line },
  authIntro: {
    alignItems: "center",
    gap: 7,
    paddingVertical: 12,
  },
  authIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.pale,
  },
  heading: { ...typography.title, textAlign: "center" },
  description: { ...typography.caption, textAlign: "center", maxWidth: 310 },
  fields: { gap: 16, marginVertical: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 6,
  },
  bold: { fontFamily: "DMSans_600SemiBold", fontSize: 16, color: color.ink },
  small: { fontSize: 14, lineHeight: 21, color: color.muted },
  error: { fontSize: 15, lineHeight: 22, color: color.danger, marginBottom: 4 },
  notice: {
    fontSize: 15,
    lineHeight: 22,
    color: color.accent,
    marginBottom: 4,
  },
});
