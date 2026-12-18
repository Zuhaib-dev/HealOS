import { Request, Response, NextFunction } from "express";
import { API_PREFIX } from "@healos/shared";
import jwt from "jsonwebtoken";
import { MobileSession } from "../models/mobile-session.model.js";
import {
  mobileEligible,
  mobileAllowed,
} from "../services/mobile-session.service.js";
import { StatusCodes } from "http-status-codes";
import { envConfig } from "../config/env";
import { User, IUser, UserRole } from "../models";

// Extend Express Request object to include the user
declare global {
  namespace Express {
    interface Request {
      user?: IUser;
      mobileSessionId?: string;
    }
  }
}

interface JwtPayload {
  userId: string;
  role: UserRole;
  tokenVersion?: number;
  sid?: string;
  aud?: string;
}

export const verifyToken = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    let token: string | undefined;

    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }

    if (!token) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Not authorized to access this route. No token provided.",
      });
      return;
    }

    const decoded = jwt.verify(token, envConfig.JWT_SECRET, {
      algorithms: ["HS256"],
    }) as JwtPayload;
    if (
      !decoded.userId ||
      (decoded.aud && decoded.aud !== "healos-patient") ||
      Boolean(decoded.sid) !== Boolean(decoded.aud)
    ) {
      res.status(401).json({ success: false, message: "Invalid session." });
      return;
    }
    res.set("Cache-Control", "private, no-store");

    const user = await User.findById(decoded.userId).select("-password");

    if (!user) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "The user belonging to this token does no longer exist.",
      });
      return;
    }

    if (user.tokenVersion !== decoded.tokenVersion) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message:
          "Your session has expired or your role was changed. Please log in again.",
      });
      return;
    }

    if (decoded.sid) {
      if (
        !mobileEligible(user) ||
        user.role !== decoded.role ||
        !(await MobileSession.exists({
          _id: decoded.sid,
          user: user._id,
          tokenVersion: user.tokenVersion,
          expiresAt: { $gt: new Date() },
        }))
      ) {
        res
          .status(401)
          .json({ success: false, message: "Please sign in again." });
        return;
      }
      if (!mobileAllowed(user.id)) {
        res
          .status(503)
          .json({ success: false, message: "Mobile access unavailable." });
        return;
      }
      req.mobileSessionId = decoded.sid;
      // Only explicitly scoped patient operations are available to a mobile token.
      const noticeRead =
        req.method === "GET" &&
        req.baseUrl === API_PREFIX + "/patient" &&
        /^\/notices(?:\/[a-f0-9]{24})?$/.test(req.path);
      const libraryRead =
        req.method === "GET" &&
        req.baseUrl === API_PREFIX + "/patient" &&
        /^\/library\/(?:(?:consultations|medications|bills|reports)(?:\/[a-f0-9]{24})?|reports\/[a-f0-9]{24}\/(?:preview|file))$/.test(
          req.path,
        );
      const visitRead =
        req.method === "GET" &&
        req.baseUrl === API_PREFIX + "/patient" &&
        /^\/(?:next-visit|appointments(?:\/[a-f0-9]{24})?)$/.test(req.path);
      const route = req.method + " " + req.baseUrl + req.path;
      const bookingAccess =
        req.baseUrl === API_PREFIX + "/appointments" &&
        ((req.method === "POST" &&
          /^\/[a-f0-9]{24}\/thread\/photos$/.test(req.path)) ||
          (req.method === "GET" &&
            /^\/[a-f0-9]{24}\/thread\/photos\/[a-f0-9-]{36}$/i.test(
              req.path,
            )) ||
          (req.method === "POST" &&
            /^\/[a-f0-9]{24}\/mobile-call$/.test(req.path)) ||
          (["GET", "POST", "PUT"].includes(req.method) &&
            /^\/[a-f0-9]{24}\/thread$/.test(req.path)) ||
          (["GET", "PUT"].includes(req.method) &&
            (/^\/[a-f0-9]{24}\/change$/.test(req.path) ||
              req.path === "/inbox" ||
              req.path === "/notifications")) ||
          (req.method === "GET" &&
            ["/doctors-list", "/availability", "/message-visits"].includes(
              req.path,
            )) ||
          (req.method === "POST" && req.path === "/book"));
      const chartAccess =
        req.baseUrl === API_PREFIX + "/patient" &&
        ((["GET", "PUT"].includes(req.method) &&
          (req.path === "/mobile-chart" ||
            /^\/mobile-chart\/doses\/[a-f0-9]{24}$/.test(req.path))) ||
          (req.method === "GET" && req.path === "/mobile-chart/overview") ||
          (req.method === "POST" &&
            [
              "/mobile-chart/upload",
              "/mobile-chart/ai",
              "/library/reports/search",
            ].includes(req.path)));
      const profileAccess =
        req.baseUrl === API_PREFIX + "/patient" &&
        req.path === "/mobile-profile" &&
        ["GET", "PUT"].includes(req.method);
      const invoiceCheckout =
        req.baseUrl === API_PREFIX + "/payment" &&
        ((req.method === "GET" &&
          ["/mobile-invoice", "/mobile-advance"].includes(req.path)) ||
          (req.method === "POST" &&
            [
              "/mobile-invoice/order",
              "/mobile-invoice/verify",
              "/mobile-advance/order",
              "/mobile-advance/verify",
              "/mobile-invoice/refunds",
            ].includes(req.path)));
      if (
        !chartAccess &&
        !invoiceCheckout &&
        !bookingAccess &&
        !profileAccess &&
        !visitRead &&
        !noticeRead &&
        !libraryRead &&
        route !== "POST " + API_PREFIX + "/auth/mobile/google/link" &&
        route !== "GET " + API_PREFIX + "/auth/me" &&
        route !== "PUT " + API_PREFIX + "/onboarding/patient-profile"
      ) {
        res.status(403).json({
          success: false,
          message: "Operation unavailable for mobile sessions.",
        });
        return;
      }
    }
    req.user = user;
    next();
  } catch (error) {
    res.status(StatusCodes.UNAUTHORIZED).json({
      success: false,
      message: "Not authorized to access this route. Invalid token.",
    });
  }
};

export const requireRole = (roles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Not authenticated.",
      });
      return;
    }

    if (!roles.includes(req.user.role)) {
      res.status(StatusCodes.FORBIDDEN).json({
        success: false,
        message: `Role ${req.user.role} is not authorized to access this route.`,
      });
      return;
    }

    next();
  };
};
