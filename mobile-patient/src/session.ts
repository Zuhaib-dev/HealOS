import {
  API_PREFIX,
  mobileSession,
  mobileMe,
  type MobileSession,
  type PatientOnboarding,
} from "@healos/shared";

export type Vault = {
  read(): Promise<string | null>;
  write(value: string): Promise<void>;
  clear(): Promise<void>;
};

export function apiOrigin(configured: string | undefined, debug: boolean) {
  // Physical Android phones can use adb reverse. Never guess a LAN host from Metro.
  if (configured === undefined && debug) return "http://127.0.0.1:5001";
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.href !== url.origin + "/") return null;
    if (url.protocol === "https:") return url.origin;
    if (
      debug &&
      ["http://127.0.0.1:5001", "http://10.0.2.2:5001"].includes(url.origin)
    )
      return url.origin;
  } catch {
    /* Invalid public configuration. */
  }
  return null;
}

export class AuthError extends Error {
  constructor(status: number, verification = false) {
    super("Authentication request failed");
    this.status = status;
    this.verification = verification;
  }
  readonly status: number;
  readonly verification: boolean;
}

export class PatientSession {
  private account: MobileSession | null = null;
  private validUntil = 0;
  private generation = 0;
  private pending = new Set<AbortController>();
  private persistence = Promise.resolve();
  private rotation: Promise<void> | null = null;
  private remember = false;
  private readonly origin: string | null;
  private readonly vault: Vault;

  constructor(origin: string | null, vault: Vault) {
    this.origin = origin;
    this.vault = vault;
  }

  private ensureCurrent(generation: number) {
    if (generation !== this.generation) throw new AuthError(499);
  }

  private async request(
    path: string,
    body?: unknown,
    token?: string,
    method = body ? "POST" : "GET",
  ) {
    if (!this.origin) throw new AuthError(0);
    const generation = this.generation;
    const controller = new AbortController();
    this.pending.add(controller);
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await fetch(this.origin + API_PREFIX + path, {
        method,
        signal: controller.signal,
        credentials: "omit",
        redirect: "error",
        headers: {
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data =
        response.status === 204
          ? null
          : await response.json().catch(() => null);
      this.ensureCurrent(generation);
      if (!response.ok)
        throw new AuthError(
          response.status,
          data?.requiresVerification === true,
        );
      if (response.status !== 204 && data?.success !== true)
        throw new AuthError(502);
      return data as unknown;
    } catch (error) {
      this.ensureCurrent(generation);
      if (error instanceof AuthError) throw error;
      throw new AuthError(0);
    } finally {
      clearTimeout(timeout);
      this.pending.delete(controller);
    }
  }

  private persist(task: () => Promise<void>) {
    // Logout must finish clearing storage after any write already in flight.
    const current = this.persistence.then(task);
    this.persistence = current.catch(() => {});
    return current;
  }

  private async accept(data: unknown, generation: number, remember: boolean) {
    this.ensureCurrent(generation);
    const parsed = mobileSession.safeParse(data);
    if (
      !parsed.success ||
      (this.account && parsed.data.user.id !== this.account.user.id)
    )
      throw new AuthError(401);
    const account = parsed.data;
    this.account = account;
    this.remember = remember;
    this.validUntil = Date.now() + (account.expiresIn - 30) * 1000;
    if (remember) {
      try {
        await this.persist(() =>
          this.vault.write(
            JSON.stringify({
              origin: this.origin,
              refreshToken: account.refreshToken,
            }),
          ),
        );
      } catch {
        throw new AuthError(507);
      }
      this.ensureCurrent(generation);
    }
  }

  async send(
    action: "register" | "resend-otp" | "forgot-password" | "reset-password",
    body: unknown,
  ) {
    const prefix =
      action === "register" || action === "reset-password"
        ? "/auth/mobile/"
        : "/auth/";
    await this.request(prefix + action, body);
  }

  async signIn(
    action: "login" | "verify-otp",
    body: unknown,
    remember: boolean,
  ) {
    const generation = this.generation;
    const data = await this.request("/auth/mobile/" + action, body);
    return this.establish(data, generation, remember);
  }

  private async establish(
    data: unknown,
    generation: number,
    remember: boolean,
  ) {
    try {
      await this.accept(data, generation, remember);
      return await this.me();
    } catch (error) {
      if (generation === this.generation) await this.logout();
      throw error;
    }
  }

  async unlock() {
    const generation = this.generation;
    const saved = await this.vault.read();
    this.ensureCurrent(generation);
    let parsed;
    try {
      parsed = saved && JSON.parse(saved);
    } catch {
      throw new AuthError(401);
    }
    if (
      parsed?.origin !== this.origin ||
      typeof parsed?.refreshToken !== "string"
    )
      throw new AuthError(401);
    try {
      const result = await this.request("/auth/mobile/refresh", {
        refreshToken: parsed.refreshToken,
      });
      return this.establish(result, generation, true);
    } catch (error) {
      if (
        generation === this.generation &&
        error instanceof AuthError &&
        error.status === 401
      )
        await this.logout();
      throw error;
    }
  }

  private async renew() {
    if (!this.account) throw new AuthError(401);
    if (!this.rotation) {
      const generation = this.generation;
      const { refreshToken } = this.account;
      this.rotation = this.request("/auth/mobile/refresh", { refreshToken })
        .then((result) => this.accept(result, generation, this.remember))
        .catch(async (error) => {
          if (
            generation === this.generation &&
            error instanceof AuthError &&
            (error.status === 401 || error.status === 507)
          )
            await this.logout();
          throw error;
        })
        .finally(() => {
          if (generation === this.generation) this.rotation = null;
        });
    }
    return this.rotation;
  }

  async me() {
    const generation = this.generation;
    if (Date.now() >= this.validUntil) await this.renew();
    this.ensureCurrent(generation);
    if (!this.account) throw new AuthError(401);
    const token = this.account.token;
    let data;
    try {
      data = await this.request("/auth/me", undefined, token);
    } catch (error) {
      if (!(error instanceof AuthError && error.status === 401)) throw error;
      if (this.account.token === token) await this.renew();
      this.ensureCurrent(generation);
      data = await this.request("/auth/me", undefined, this.account.token);
    }
    this.ensureCurrent(generation);
    const result = mobileMe.safeParse(data);
    if (!result.success || result.data.user.id !== this.account.user.id)
      throw new AuthError(401);
    return result.data.user;
  }

  async onboard(details: PatientOnboarding) {
    const generation = this.generation;
    if (Date.now() >= this.validUntil) await this.renew();
    this.ensureCurrent(generation);
    if (!this.account) throw new AuthError(401);
    // Never automatically replay a profile change after an ambiguous response.
    let data;
    try {
      data = await this.request(
        "/onboarding/patient-profile",
        details,
        this.account.token,
        "PUT",
      );
    } catch (error) {
      this.ensureCurrent(generation);
      // The profile may have been completed in another session.
      if (error instanceof AuthError && error.status === 409) return this.me();
      throw error;
    }
    return this.establish(data, generation, this.remember);
  }

  private invalidate() {
    this.generation++;
    this.pending.forEach((controller) => controller.abort());
    this.account = null;
    this.rotation = null;
    this.validUntil = 0;
    this.remember = false;
  }

  lock() {
    if (!this.remember) return false;
    this.invalidate();
    return true;
  }

  async logout() {
    const token = this.account?.refreshToken;
    this.invalidate();
    await this.persist(async () => {
      let refreshToken = token;
      if (!refreshToken) {
        try {
          const stored = JSON.parse((await this.vault.read()) ?? "null");
          if (stored?.origin === this.origin)
            refreshToken = stored.refreshToken;
        } catch {
          /* Erase corrupt or inaccessible credentials below. */
        }
      }
      await this.vault.clear();
      if (refreshToken)
        void this.request("/auth/mobile/logout", { refreshToken }).catch(
          () => {},
        );
    });
  }
}
