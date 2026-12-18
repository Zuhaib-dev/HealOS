export type ReleaseStatus = "required" | "available" | "current";
export function releaseStatus(build: number, body: unknown): ReleaseStatus {
  if (
    !body ||
    typeof body !== "object" ||
    !("minimum" in body) ||
    !("latest" in body)
  )
    return "current";
  const { minimum, latest } = body;
  if (
    typeof minimum !== "number" ||
    typeof latest !== "number" ||
    !Number.isSafeInteger(minimum) ||
    !Number.isSafeInteger(latest) ||
    minimum < 1 ||
    minimum > latest ||
    !Number.isSafeInteger(build) ||
    build < 1
  )
    return "current";
  return build < minimum
    ? "required"
    : build < latest
      ? "available"
      : "current";
}
export async function checkRelease(origin: string, build: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(origin + "/mobile-release/android", {
      credentials: "omit",
      redirect: "error",
      signal: controller.signal,
    });
    if (response.ok) return releaseStatus(build, await response.json());
  } catch {
    /* Offline users can still open the connection check. */
  } finally {
    clearTimeout(timeout);
  }
  return "current" as const;
}
