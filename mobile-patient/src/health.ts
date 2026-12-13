// The Express liveness route is outside /api/v1. Never send patient credentials.
export function healthUrl(
  origin: string | undefined,
  developmentDevice: "android" | "ios" | null,
): string | null {
  if (origin === undefined && developmentDevice) {
    const host = developmentDevice === "android" ? "10.0.2.2" : "127.0.0.1";
    return `http://${host}:5001/health`;
  }

  if (!origin) return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.href !== `${url.origin}/`) return null;
    return `${url.origin}/health`;
  } catch {
    return null;
  }
}

export async function checkHealth(url: string, controller: AbortController) {
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      credentials: "omit",
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const body: unknown = await response.json();
    return (
      !controller.signal.aborted &&
      typeof body === "object" &&
      body !== null &&
      "success" in body &&
      body.success === true &&
      "message" in body &&
      typeof body.message === "string" &&
      body.message.startsWith("HealOS v")
    );
  } catch {
    // Keep transport errors and raw server responses out of logs and UI.
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
