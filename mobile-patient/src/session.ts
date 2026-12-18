import {
  API_PREFIX,
  photoPreview,
  refundSummary,
  pendingAdvance,
  callAccess,
  messageVisits,
  checkoutAvailability,
  checkoutCallback,
  nativeOrder,
  doseList,
  doseChange,
  chartChange,
  chartResponse,
  healthOverview,
  aiQuestion,
  aiAnswer,
  reportFile,
  reportUpload,
  reportSaved,
  type AIQuestion,
  messageInput,
  visitThread,
  notificationSettings,
  patientInbox,
  inboxChange,
  pushInput,
  changeResponse,
  changeInput,
  type ChangeInput,
  noticeList,
  noticeDetail,
  mobileSession,
  mobileMe,
  nextVisitResponse,
  libraryKind,
  libraryPage,
  libraryDetail,
  libraryQuery,
  reportSearch,
  libraryPreview,
  type LibraryKind,
  visitPageResponse,
  visitDetailResponse,
  visitId,
  visitQuery,
  type VisitView,
  directory,
  availabilityResponse,
  bookingReceipt,
  bookingKey,
  mobileBooking,
  profileEdit,
  profileResponse,
  type BookingInput,
  type EditableProfile,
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

type Checkout = (details: {
  key: string;
  order_id: string;
  amount: number;
  currency: "INR";
}) => Promise<unknown>;
export class PatientSession {
  private readonly subscribers = new Set<() => void>();
  onUpdate(callback: () => void) {
    this.subscribers.add(callback);
    return () => {
      this.subscribers.delete(callback);
    };
  }
  watchUpdates() {
    if (!this.origin?.startsWith("https://")) return;
    const origin = this.origin;
    const generation = this.generation;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disconnect: (() => void) | undefined;
    let queued: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (!stopped) timer = setTimeout(connect, 15000);
    };
    const connect = async () => {
      try {
        const { io } = await import("socket.io-client");
        if (stopped || this.generation !== generation) return;
        if (Date.now() >= this.validUntil) await this.renew();
        if (stopped || this.generation !== generation || !this.account) return;
        const socket = io(origin, {
          auth: { patientUpdates: this.account.token },
          transports: ["websocket"],
          forceNew: true,
          reconnection: false,
          timeout: 10000,
        });
        disconnect = () => {
          socket.removeAllListeners();
          socket.disconnect();
        };
        socket.on("patient:refresh", () => {
          if (!queued)
            queued = setTimeout(() => {
              queued = undefined;
              if (!stopped && this.generation === generation)
                for (const notify of this.subscribers) notify();
            }, 400);
        });
        const retry = () => {
          disconnect?.();
          schedule();
        };
        socket.once("connect_error", retry);
        socket.once("disconnect", retry);
      } catch {
        schedule();
      }
    };
    void connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(queued);
      disconnect?.();
    };
  }
  private nativeCheckoutOpen = false;

  private pickerOpen = false;
  isNativePickerOpen() {
    return this.pickerOpen;
  }
  async withPrivatePicker<T>(pick: () => Promise<T>) {
    if (!this.account || this.pickerOpen) throw new AuthError(401);
    const generation = this.generation;
    this.pickerOpen = true;
    try {
      const result = await pick();
      this.ensureCurrent(generation);
      return result;
    } finally {
      this.pickerOpen = false;
    }
  }
  isNativeCheckoutOpen() {
    return this.nativeCheckoutOpen;
  }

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
    signal?: AbortSignal,
    idempotencyKey?: string,
  ) {
    if (!this.origin) throw new AuthError(0);
    const generation = this.generation;
    const controller = new AbortController();
    if (signal?.aborted) throw new AuthError(499);
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort);
    this.pending.add(controller);
    const multipart =
      typeof FormData !== "undefined" && body instanceof FormData;
    const timeout = setTimeout(
      () => controller.abort(),
      path.endsWith("/ai")
        ? 45000
        : multipart || path.endsWith("/file")
          ? 30_000
          : 15_000,
    );
    try {
      const response = await fetch(this.origin + API_PREFIX + path, {
        method,
        signal: controller.signal,
        credentials: "omit",
        redirect: "error",
        headers: {
          Accept: "application/json",
          "X-HealOS-Checkout":
            process.env.EXPO_PUBLIC_PRIVATE_TEST === "1" ? "sandbox" : "2",
          "X-HealOS-Records": "2",
          ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
          ...(body && !multipart ? { "Content-Type": "application/json" } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: multipart ? body : body ? JSON.stringify(body) : undefined,
      });
      const data =
        response.status === 204
          ? null
          : await response.json().catch(() => null);
      this.ensureCurrent(generation);
      if (signal?.aborted) throw new AuthError(499);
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
      if (signal?.aborted) throw new AuthError(499);
      if (error instanceof AuthError) throw error;
      throw new AuthError(0);
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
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
    action: "login" | "verify-otp" | "google",
    body: unknown,
    remember: boolean,
  ) {
    const generation = this.generation;
    if (action === "google" && !this.origin?.startsWith("https://"))
      throw new AuthError(403);
    const data = await this.request("/auth/mobile/" + action, body);
    return this.establish(data, generation, remember);
  }

  async linkGoogle(pick: () => Promise<string | null>) {
    if (!this.origin?.startsWith("https://")) throw new AuthError(403);
    const idToken = await this.withPrivatePicker(pick);
    if (!idToken) return false;
    await this.write("/auth/mobile/google/link", { idToken }, "POST");
    return true;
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

  private async read(path: string, signal?: AbortSignal) {
    const generation = this.generation;
    if (signal?.aborted) throw new AuthError(499);
    if (Date.now() >= this.validUntil) await this.renew();
    this.ensureCurrent(generation);
    if (!this.account) throw new AuthError(401);
    const token = this.account.token;
    let data;
    try {
      data = await this.request(path, undefined, token, "GET", signal);
    } catch (error) {
      this.ensureCurrent(generation);
      if (error instanceof AuthError && [0, 502, 504].includes(error.status)) {
        // Retry a read only. Never replay a write or session rotation.
        await new Promise((resolve) => setTimeout(resolve, 350));
        this.ensureCurrent(generation);
        if (!this.account) throw new AuthError(401);
        return this.request(path, undefined, this.account.token, "GET", signal);
      }
      if (!(error instanceof AuthError && error.status === 401)) throw error;
      if (this.account.token === token) await this.renew();
      this.ensureCurrent(generation);
      data = await this.request(
        path,
        undefined,
        this.account.token,
        "GET",
        signal,
      );
    }
    this.ensureCurrent(generation);
    return data;
  }

  async me() {
    const result = mobileMe.safeParse(await this.read("/auth/me"));
    if (!result.success || result.data.user.id !== this.account?.user.id)
      throw new AuthError(401);
    return result.data.user;
  }

  async nextVisit(signal?: AbortSignal) {
    const result = nextVisitResponse.safeParse(
      await this.read("/patient/next-visit", signal),
    );
    if (!result.success) throw new AuthError(502);
    return result.data.visit;
  }

  async notices(signal?: AbortSignal) {
    const parsed = noticeList.safeParse(
      await this.read("/patient/notices", signal),
    );
    if (!parsed.success) throw new AuthError(502);
    return parsed.data.notices;
  }
  async notice(id: string, signal?: AbortSignal) {
    if (!visitId.safeParse(id).success) throw new AuthError(400);
    const parsed = noticeDetail.safeParse(
      await this.read("/patient/notices/" + id, signal),
    );
    if (!parsed.success || parsed.data.id !== id) throw new AuthError(502);
    return parsed.data;
  }
  async records(
    kind: LibraryKind,
    cursor?: string,
    signal?: AbortSignal,
    title?: string,
  ) {
    if (
      !libraryKind.safeParse(kind).success ||
      !libraryQuery.safeParse({ cursor }).success
    )
      throw new AuthError(400);
    if (title && kind !== "reports") throw new AuthError(400);
    const result = libraryPage.safeParse(
      title
        ? await this.write(
            "/patient/library/reports/search",
            reportSearch.parse({ title, cursor }),
            "POST",
            undefined,
            signal,
          )
        : await this.read(
            "/patient/library/" + kind + (cursor ? "?cursor=" + cursor : ""),
            signal,
          ),
    );
    if (
      !result.success ||
      result.data.kind !== kind ||
      (result.data.nextCursor &&
        (result.data.nextCursor === cursor ||
          result.data.nextCursor !== result.data.items.at(-1)?.id))
    )
      throw new AuthError(502);
    return result.data;
  }
  async record(kind: LibraryKind, id: string, signal?: AbortSignal) {
    if (!libraryKind.safeParse(kind).success || !visitId.safeParse(id).success)
      throw new AuthError(400);
    const result = libraryDetail.safeParse(
      await this.read("/patient/library/" + kind + "/" + id, signal),
    );
    if (!result.success || result.data.kind !== kind || result.data.id !== id)
      throw new AuthError(502);
    return result.data;
  }
  async openMobileCall(id: string) {
    if (!this.origin?.startsWith("https://")) throw new AuthError(403);
    const generation = this.generation;
    const response = callAccess.parse(
      await this.write(
        "/appointments/" + visitId.parse(id) + "/mobile-call",
        {},
        "POST",
      ),
    );
    this.ensureCurrent(generation);
    return { ...response, origin: this.origin };
  }

  async messageVisits(signal?: AbortSignal) {
    return messageVisits.parse(
      await this.read("/appointments/message-visits", signal),
    ).visits;
  }

  async threadPhoto(id: string, key: string, signal?: AbortSignal) {
    const data = photoPreview.parse(
      await this.read(
        "/appointments/" +
          visitId.parse(id) +
          "/thread/photos/" +
          messageInput.shape.key.parse(key),
        signal,
      ),
    );
    return "data:image/jpeg;base64," + data.jpeg;
  }
  async markRead(id: string, sent: string) {
    await this.write(
      "/appointments/" + visitId.parse(id) + "/thread",
      { sent },
      "PUT",
    );
  }
  async thread(
    id: string,
    input?: {
      text: string;
      key: string;
      reportId?: string;
      photo?: { uri: string; type: string };
    },
    signal?: AbortSignal,
  ) {
    const path = "/appointments/" + visitId.parse(id) + "/thread";
    let payload: unknown;
    if (input?.photo) {
      const { photo, ...rest } = input;
      const message = messageInput.parse(rest);
      if (
        message.reportId ||
        !/^content:\/\/|^file:\/\//.test(photo.uri) ||
        !["image/jpeg", "image/png"].includes(photo.type)
      )
        throw new AuthError(400);
      const form = new FormData();
      form.append("key", message.key);
      form.append("text", message.text);
      // React Native's multipart encoder reads only this user-selected content URI.
      form.append("photo", {
        uri: photo.uri,
        type: photo.type,
        name: "photo",
      } as unknown as Blob);
      payload = await this.write(path + "/photos", form, "POST");
    } else {
      payload = input
        ? await this.write(path, messageInput.parse(input), "POST")
        : await this.read(path, signal);
    }
    const data = visitThread.parse(payload);
    if (data.id !== id) throw new AuthError(502);
    return data;
  }
  async change(id: string, input?: ChangeInput, signal?: AbortSignal) {
    const path = "/appointments/" + visitId.parse(id) + "/change";
    const data = changeResponse.parse(
      input
        ? await this.write(path, changeInput.parse(input), "PUT")
        : await this.read(path, signal),
    );
    if (data.id !== id) throw new AuthError(502);
    return data;
  }
  alertScope() {
    return this.origin && this.account
      ? JSON.stringify([this.origin, this.account.user.id])
      : null;
  }
  async useAlertChannel() {
    await this.write("/appointments/inbox", { audible: true }, "PUT");
  }
  async inbox(
    change?: { quiet: boolean } | { offers: boolean } | { read: string },
  ) {
    const path = "/appointments/inbox";
    return patientInbox.parse(
      change
        ? await this.write(path, inboxChange.parse(change), "PUT")
        : await this.read(path),
    );
  }
  async notifications(token?: string | null) {
    const path = "/appointments/notifications";
    return notificationSettings.parse(
      token === undefined
        ? await this.read(path)
        : await this.write(
            path,
            pushInput.parse({ token, audible: true }),
            "PUT",
          ),
    );
  }
  async checkoutMode(signal?: AbortSignal) {
    if (!this.origin?.startsWith("https://")) return null;
    const info = checkoutAvailability.parse(
      await this.read("/payment/mobile-invoice", signal),
    );
    if (process.env.EXPO_PUBLIC_PRIVATE_TEST === "1" && info.mode === "live")
      return null;
    return info.available ? (info.mode ?? ("sandbox" as const)) : null;
  }
  async invoiceCheckoutAvailable(signal?: AbortSignal) {
    return Boolean(await this.checkoutMode(signal));
  }

  async refundStatus(id: string) {
    return refundSummary.parse(
      await this.write(
        "/payment/mobile-invoice/refunds",
        { invoiceId: visitId.parse(id) },
        "POST",
      ),
    );
  }

  async pendingAdvance(signal?: AbortSignal) {
    if (!(await this.invoiceCheckoutAvailable(signal))) return null;
    return pendingAdvance.parse(
      await this.read("/payment/mobile-advance", signal),
    ).hold;
  }

  async payInvoice(id: string, expectedAmount: number, open?: Checkout) {
    return this.checkout("invoice", id, expectedAmount, open);
  }
  async payAdvance(id: string, expectedAmount: number, open?: Checkout) {
    return this.checkout("advance", id, expectedAmount, open);
  }

  private async checkout(
    kind: "invoice" | "advance",
    id: string,
    expectedAmount: number,
    open?: Checkout,
  ) {
    const generation = this.generation;
    const mode = await this.checkoutMode();
    if (!mode) throw new AuthError(403);
    this.ensureCurrent(generation);
    const targetId = visitId.parse(id);
    const target =
      kind === "invoice"
        ? { invoiceId: targetId }
        : { appointmentId: targetId };
    const path = "/payment/mobile-" + kind;
    const result = nativeOrder.parse(
      await this.write(
        path + "/order",
        {
          ...target,
          ...(!open ? { checkOnly: true } : {}),
        },
        "POST",
      ),
    );
    this.ensureCurrent(generation);
    if (result.paymentApplied || !open) return result.paymentApplied === true;
    if (
      !result.order ||
      !result.keyId ||
      !result.keyId.startsWith(mode === "live" ? "rzp_live_" : "rzp_test_") ||
      result.order.amount !== expectedAmount
    )
      throw new AuthError(409);
    this.nativeCheckoutOpen = true;
    let receipt: unknown;
    try {
      receipt = await open({
        key: result.keyId,
        order_id: result.order.id,
        amount: result.order.amount,
        currency: result.order.currency,
      });
    } finally {
      this.nativeCheckoutOpen = false;
    }
    const details = checkoutCallback.parse(receipt);
    this.ensureCurrent(generation);
    if (details.razorpay_order_id !== result.order.id) throw new AuthError(409);
    await this.write(path + "/verify", { ...target, ...details }, "POST");
    return true;
  }

  async reportPreview(id: string, signal?: AbortSignal) {
    return (await this.reportPage(id, 1, signal)).uri;
  }
  async reportPage(id: string, page: number, signal?: AbortSignal) {
    if (!Number.isInteger(page) || page < 1 || page > 50)
      throw new AuthError(400);
    if (!visitId.safeParse(id).success) throw new AuthError(400);
    const result = libraryPreview.safeParse(
      await this.read(
        "/patient/library/reports/" +
          id +
          "/preview" +
          (page === 1 ? "" : "?page=" + page),
        signal,
      ),
    );
    if (!result.success || result.data.id !== id) throw new AuthError(502);
    if ((result.data.page ?? 1) !== page || page > (result.data.pageCount ?? 1))
      throw new AuthError(502);
    return {
      uri: "data:image/jpeg;base64," + result.data.jpeg,
      count: result.data.pageCount ?? 1,
    };
  }

  async visits(view: VisitView, cursor?: string, signal?: AbortSignal) {
    if (!visitQuery.safeParse({ view, cursor }).success)
      throw new AuthError(400);
    const path =
      "/patient/appointments?view=" +
      view +
      (cursor ? "&cursor=" + cursor : "");
    const result = visitPageResponse.safeParse(await this.read(path, signal));
    if (!result.success || (cursor && result.data.nextCursor === cursor))
      throw new AuthError(502);
    return result.data;
  }

  async visitDetail(id: string, signal?: AbortSignal) {
    if (!visitId.safeParse(id).success) throw new AuthError(400);
    const result = visitDetailResponse.safeParse(
      await this.read("/patient/appointments/" + id, signal),
    );
    if (!result.success || result.data.visit.id !== id)
      throw new AuthError(502);
    return result.data.visit;
  }

  async doctors(signal?: AbortSignal) {
    return directory.parse(
      await this.read("/appointments/doctors-list", signal),
    );
  }
  async availability(doctorId: string, date: string, signal?: AbortSignal) {
    visitId.parse(doctorId);
    return availabilityResponse.parse(
      await this.read(
        "/appointments/availability?doctorId=" +
          doctorId +
          "&date=" +
          encodeURIComponent(date),
        signal,
      ),
    );
  }
  private async write(
    path: string,
    body: unknown,
    method: string,
    key?: string,
    signal?: AbortSignal,
  ) {
    const generation = this.generation;
    if (Date.now() >= this.validUntil) await this.renew();
    this.ensureCurrent(generation);
    if (!this.account) throw new AuthError(401);
    return this.request(path, body, this.account.token, method, signal, key);
  }
  async book(details: BookingInput, key: string) {
    return bookingReceipt.parse(
      await this.write(
        "/appointments/book",
        mobileBooking.parse(details),
        "POST",
        bookingKey.parse(key),
      ),
    ).appointment;
  }
  async doses(
    id: string,
    update?: { date: string; medicine: string; taken: boolean },
    signal?: AbortSignal,
  ) {
    const path = "/patient/mobile-chart/doses/" + visitId.parse(id);
    const response = update
      ? await this.write(
          path,
          doseChange.parse({ ...update, prescription: id }),
          "PUT",
        )
      : await this.read(path, signal);
    return doseList.parse(response);
  }
  async chart(signal?: AbortSignal) {
    return chartResponse.parse(await this.read("/patient/mobile-chart", signal))
      .profile;
  }
  async changeChart(value: unknown) {
    return chartResponse.parse(
      await this.write(
        "/patient/mobile-chart",
        chartChange.parse(value),
        "PUT",
      ),
    ).profile;
  }
  async overview(signal?: AbortSignal) {
    return healthOverview.parse(
      await this.read("/patient/mobile-chart/overview", signal),
    );
  }
  async ask(input: AIQuestion) {
    return aiAnswer.parse(
      await this.write(
        "/patient/mobile-chart/ai",
        aiQuestion.parse(input),
        "POST",
      ),
    ).text;
  }
  async upload(title: string, file: { uri: string; type: string }) {
    const body = new FormData();
    body.append("title", reportUpload.parse({ title }).title);
    body.append("file", {
      ...file,
      name: "report." + file.type.split("/")[1],
    } as unknown as Blob);
    return reportSaved.parse(
      await this.write("/patient/mobile-chart/upload", body, "POST"),
    ).id;
  }
  async original(id: string, signal?: AbortSignal) {
    const file = reportFile.parse(
      await this.read(
        "/patient/library/reports/" + visitId.parse(id) + "/file",
        signal,
      ),
    );
    if (file.id !== id) throw new AuthError(502);
    return file;
  }
  async profile(signal?: AbortSignal) {
    return profileResponse.parse(
      await this.read("/patient/mobile-profile", signal),
    ).profile;
  }
  async saveProfile({ version, ...details }: EditableProfile) {
    return profileResponse.parse(
      await this.write(
        "/patient/mobile-profile",
        profileEdit.parse({ version, details }),
        "PUT",
      ),
    ).profile;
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
    this.nativeCheckoutOpen = false;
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
