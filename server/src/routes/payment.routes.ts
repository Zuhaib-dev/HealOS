import { envConfig } from "../config/env";
import { Router } from "express";
import {
  mobileAdvance,
  mobileRefundStatus,
  pendingMobileAdvance,
  createRazorpayOrder,
  verifyPayment,
} from "../controllers/payment.controller.js";
import { verifyToken } from "../middleware/auth.middleware.js";

import { z } from "zod";
import { visitId } from "@healos/shared";
import { mobileCheckoutEnabled } from "../services/mobile-checkout-policy.js";
import { PatientProfile, UserRole } from "../models";
import { careLimit } from "../middleware/rate-limit.js";
import type { RequestHandler } from "express";

const router = Router();
const eligible: RequestHandler = async (req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  if (
    !req.mobileSessionId ||
    req.user?.role !== UserRole.PATIENT ||
    !req.user.isEmailVerified ||
    !(await PatientProfile.exists({ user: req.user.id, isComplete: true }))
  ) {
    res.sendStatus(403);
    return;
  }
  next();
};
const requireCheckout: RequestHandler = (req, res, next) => {
  if (!mobileCheckoutEnabled(req)) {
    res.sendStatus(403);
    return;
  }
  next();
};
router.get(
  "/mobile-advance",
  verifyToken,
  eligible,
  requireCheckout,
  pendingMobileAdvance,
);
router.post(
  "/mobile-advance/order",
  verifyToken,
  eligible,
  requireCheckout,
  careLimit("advance-order", 8),
  mobileAdvance(false),
);
router.post(
  "/mobile-advance/verify",
  verifyToken,
  eligible,
  requireCheckout,
  careLimit("advance-verify", 10),
  mobileAdvance(true),
);
router.post(
  "/mobile-invoice/refunds",
  verifyToken,
  eligible,
  requireCheckout,
  careLimit("refund-status", 6),
  mobileRefundStatus,
);
const invoice = z.object({ invoiceId: visitId }).strict();
const invoiceOrder = invoice.extend({ checkOnly: z.literal(true).optional() });
const verification = invoice
  .extend({
    razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9]+$/),
    razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9]+$/),
    razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const validate =
  (schema: typeof invoiceOrder | typeof verification): RequestHandler =>
  (req, res, next) => {
    if (!schema.safeParse(req.body).success) {
      res.sendStatus(400);
      return;
    }
    next();
  };
router.get("/mobile-invoice", verifyToken, eligible, (req, res) => {
  const available = mobileCheckoutEnabled(req);
  res.json({
    success: true,
    available,
    ...(available && envConfig.MOBILE_CHECKOUT === "live"
      ? { mode: "live" }
      : {}),
  });
});
router.post(
  "/mobile-invoice/order",
  verifyToken,
  eligible,
  requireCheckout,
  validate(invoiceOrder),
  careLimit("invoice-order", 6),
  createRazorpayOrder,
);
router.post(
  "/mobile-invoice/verify",
  verifyToken,
  eligible,
  requireCheckout,
  validate(verification),
  careLimit("invoice-verify", 10),
  verifyPayment,
);

// Order generation usually requires auth, but payment verification might come from frontend or webhook
router.post("/create-order", verifyToken, createRazorpayOrder);
router.post("/verify", verifyToken, verifyPayment);

export default router;
