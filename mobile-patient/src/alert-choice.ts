export type Choice = "on" | "off";
export function savedChoices(raw: string | null): [string, Choice][] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (row): row is [string, Choice] =>
            Array.isArray(row) &&
            row.length === 2 &&
            typeof row[0] === "string" &&
            (row[1] === "on" || row[1] === "off"),
        )
      : [];
  } catch {
    return [];
  }
}
export function saveChoice(raw: string | null, scope: string, value: Choice) {
  return JSON.stringify(
    [
      [scope, value],
      ...savedChoices(raw).filter(([key]) => key !== scope),
    ].slice(0, 8),
  );
}
export function alertPlan(
  remote: { available: boolean; enabled: boolean },
  permission: { granted: boolean; canAskAgain: boolean },
  choice?: Choice,
) {
  if (remote.enabled && !permission.granted) return "revoke";
  if (!remote.available) return "unavailable";
  if (remote.enabled) return "enabled";
  if (choice === "off" || (!permission.granted && !permission.canAskAgain))
    return "skip";
  if (choice === "on") return permission.granted ? "restore" : "skip";
  return "offer";
}
