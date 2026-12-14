import { envConfig } from "../config/env.js";

export const mobileCheckoutEnabled = () =>
  envConfig.NODE_ENV !== "production" &&
  envConfig.MOBILE_CHECKOUT === "sandbox" &&
  /^rzp_test_[A-Za-z0-9]+$/.test(envConfig.RAZORPAY_KEY_ID ?? "") &&
  Boolean(envConfig.RAZORPAY_KEY_SECRET);
