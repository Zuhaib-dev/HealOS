// The Express liveness route is outside /api/v1. Never send patient credentials.
export async function checkHealth(url: string, controller: AbortController) {
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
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
