import { useEffect, useState } from "react";
import { StyleSheet, Switch, Text, View } from "react-native";
import { Icon } from "./Artwork";
import { color, layout, typography } from "./theme";
import { playConfirmation, setSoundEnabled, soundEnabled } from "./sound";

export function FeedbackSettings() {
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void soundEnabled()
      .then((value) => {
        if (active) {
          setEnabled(value);
          setReady(true);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>
        App feedback
      </Text>
      <View style={styles.row}>
        <View style={styles.icon}>
          <Icon name={enabled ? "sound" : "silent"} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.label}>Confirmation sounds</Text>
          <Text style={styles.description}>
            A soft tone after a successful action.
          </Text>
        </View>
        <Switch
          value={enabled}
          disabled={!ready || busy}
          accessibilityLabel="Confirmation sounds"
          trackColor={{ true: color.accent }}
          onValueChange={(next) => {
            setBusy(true);
            setError(false);
            void setSoundEnabled(next)
              .then(() => {
                setEnabled(next);
                if (next) void playConfirmation();
              })
              .catch(() => setError(true))
              .finally(() => setBusy(false));
          }}
        />
      </View>
      {error && (
        <Text accessibilityRole="alert" style={styles.description}>
          Sound preferences are unavailable.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: {
    padding: 16,
    gap: 10,
    borderColor: color.line,
    borderWidth: 1,
    borderRadius: layout.radius,
    backgroundColor: color.surface,
  },
  heading: typography.section,
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: layout.target,
  },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: color.pale,
    alignItems: "center",
    justifyContent: "center",
  },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  label: typography.label,
  description: typography.caption,
});
