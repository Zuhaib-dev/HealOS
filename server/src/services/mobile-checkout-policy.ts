import type { Request } from "express";
import { envConfig } from "../config/env.js";

export function mobileCheckoutEnabled(req: Request) {
  const key = envConfig.RAZORPAY_KEY_ID ?? "";
  if (!envConfig.RAZORPAY_KEY_SECRET) return false;
  if (envConfig.MOBILE_CHECKOUT === "sandbox")
    return (
      envConfig.NODE_ENV !== "production" && /^rzp_test_[A-Za-z0-9]+$/.test(key)
    );
  // The original APK labels every advance as a test payment.
  return (
    req.get("X-HealOS-Checkout") === "2" &&
    envConfig.MOBILE_CHECKOUT === "live" &&
    envConfig.NODE_ENV === "production" &&
    /^rzp_live_[A-Za-z0-9]+$/.test(key)
  );
}
