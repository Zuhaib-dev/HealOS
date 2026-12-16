import mongoose from "mongoose";
import { Request, Response } from "express";
import bcrypt from "bcryptjs";
import {
  patientRegistration,
  patientRecovery,
  patientLogin,
  patientVerification,
} from "@healos/shared";
import {
  startSession,
  identity,
  mobileAllowed,
} from "../services/mobile-session.service.js";
import { MobileSession } from "../models/mobile-session.model.js";
import { StatusCodes } from "http-status-codes";
import { User, UserRole, OTP } from "../models";
import { envConfig } from "../config/env";

import { z } from "zod";
import { logAudit } from "../utils/audit.js";

const isDbConnected = (res: Response): boolean => {
  if (mongoose.connection.readyState !== 1) {
    res.status(StatusCodes.SERVICE_UNAVAILABLE).json({
      success: false,
      message:
        "MongoDB database is not connected. Please start MongoDB to perform this action.",
    });
    return false;
  }
  return true;
};

// ---------------------------
// Zod Validation Schemas
// ---------------------------
const syncGoogleUserSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(1),
  googleId: z.string().trim().min(1),
  avatarUrl: z.string().optional(),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters"),
  email: z.string().trim().toLowerCase().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  otp: z.string().regex(/^\d{6}$/, "OTP must be exactly 6 digits"),
});

const resendOtpSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  otp: z.string().regex(/^\d{6}$/, "OTP must be exactly 6 digits"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const updatePhoneSchema = z.object({
  phone: z.string().trim().min(7, "Invalid phone number"),
});

import {
  generateToken,
  issueOtp,
  consumeOtp,
  normalizeUserRole,
} from "../services/auth.service.js";

const serializeAuthUser = (user: {
  _id: unknown;
  name: string;
  email: string;
  role: string;
  avatarUrl?: string;
  phone?: string;
  isEmailVerified: boolean;
}) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: normalizeUserRole(user.role),
  avatarUrl: user.avatarUrl,
  phone: user.phone,
  isEmailVerified: user.isEmailVerified,
});

const hasValidSyncSecret = (req: Request): boolean => {
  if (!envConfig.AUTH_SYNC_SECRET) {
    return false;
  }
  return req.headers["x-sync-secret"] === envConfig.AUTH_SYNC_SECRET;
};

// ---------------------------
// 1. Google OAuth Sync Endpoint
// ---------------------------
export const syncGoogleUser = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    if (!hasValidSyncSecret(req)) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Unauthorized sync request",
      });
      return;
    }

    const parsed = syncGoogleUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid payload data",
        errors: parsed.error.format(),
      });
      return;
    }

    const { email, name, googleId, avatarUrl } = parsed.data;

    let user = await User.findOne({ email });

    if (!user) {
      user = await User.create({
        email,
        name,
        googleId,
        avatarUrl,
        isEmailVerified: true, // Google OAuth users are implicitly verified
        role: UserRole.USER,
      });
    } else {
      if (user.googleId && user.googleId !== googleId) {
        res
          .status(409)
          .json({ success: false, message: "Google identity mismatch." });
        return;
      }
      let updated = false;
      if (!user.googleId) {
        user.googleId = googleId;
        updated = true;
      }
      if (!user.avatarUrl && avatarUrl) {
        user.avatarUrl = avatarUrl;
        updated = true;
      }
      if (updated) {
        await user.save();
      }
    }

    const normalizedRole = normalizeUserRole(user.role);
    const token = generateToken(
      user._id.toString(),
      normalizedRole,
      user.tokenVersion,
    );

    await logAudit(
      `user:${user._id.toString().slice(-6)}`,
      "Successful SSO login via Google",
      "account",
      "info",
    );

    res.status(StatusCodes.OK).json({
      success: true,
      token,
      user: serializeAuthUser(user),
    });
  } catch (error) {
    console.error("Authentication operation failed: syncGoogleUser");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "An error occurred while syncing the user",
    });
  }
};

// ---------------------------
// 2. Register (Email + Password)
// ---------------------------
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = (
      res.locals.patientMobile ? patientRegistration : registerSchema
    ).safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Validation error",
        errors: parsed.error.format(),
      });
      return;
    }

    const { name, email, password } = parsed.data;

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      // A pending signup must never let a second request replace credentials
      // while the original user is entering an email code. Use recovery instead.
      if (
        existingUser.isEmailVerified ||
        !existingUser.password ||
        !(await bcrypt.compare(password, existingUser.password))
      ) {
        res.status(StatusCodes.CONFLICT).json({
          success: false,
          message: res.locals.patientMobile
            ? "Please sign in or reset your password."
            : "An account with this email already exists. Please log in.",
        });
        return;
      }
    } else {
      // Create new unverified user
      const hashedPassword = await bcrypt.hash(password, 10);
      await User.create({
        name,
        email,
        password: hashedPassword,
        isEmailVerified: false,
        role: UserRole.USER,
      });
    }

    // Generate & save 6-digit OTP
    const otpRes = await issueOtp(email, "email_verification");
    if (!otpRes.success) {
      res.status(StatusCodes.BAD_GATEWAY).json(otpRes);
      return;
    }

    res.status(StatusCodes.CREATED).json({
      success: true,
      message: "Registration successful. Verification OTP sent to your email.",
      email,
    });
  } catch (error) {
    console.error("Authentication operation failed: register");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "An error occurred during registration",
    });
  }
};

// ---------------------------
// 3. Verify OTP
// ---------------------------
export const verifyOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = (
      res.locals.patientMobile ? patientVerification : verifyOtpSchema
    ).safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid OTP format",
        errors: parsed.error.format(),
      });
      return;
    }

    const { email, otp } = parsed.data;

    const otpRecord = await consumeOtp(email, otp, "email_verification");
    if (!otpRecord) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid or expired OTP code. Please request a new one.",
      });
      return;
    }

    // A delayed resend must not turn into a passwordless login after verification.
    const user = await User.findOneAndUpdate(
      {
        email,
        isEmailVerified: false,
        ...(res.locals.patientMobile
          ? { role: { $in: [UserRole.USER, UserRole.PATIENT] } }
          : {}),
      },
      { $set: { isEmailVerified: true } },
      { new: true },
    );
    if (!user) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid or expired OTP code. Please request a new one.",
      });
      return;
    }

    if (res.locals.patientMobile) {
      if (!mobileAllowed(user.id)) {
        res
          .status(503)
          .json({ success: false, message: "Mobile access unavailable." });
        return;
      }
      const session = await startSession(user);
      if (!session) {
        res
          .status(403)
          .json({ success: false, message: "Use a patient account." });
        return;
      }
      res.json(session);
      return;
    }

    // Issue JWT token
    const normalizedRole = normalizeUserRole(user.role);
    const token = generateToken(
      user._id.toString(),
      normalizedRole,
      user.tokenVersion,
    );

    res.status(StatusCodes.OK).json({
      success: true,
      message: "Email verified successfully",
      token,
      user: serializeAuthUser(user),
    });
  } catch (error) {
    console.error("Authentication operation failed: verifyOtp");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "An error occurred during OTP verification",
    });
  }
};

// ---------------------------
// 4. Resend OTP
// ---------------------------
export const resendOtp = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = resendOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid email",
      });
      return;
    }

    const { email } = parsed.data;

    const pending = await User.exists({ email, isEmailVerified: false });
    if (pending) {
      const result = await issueOtp(email, "email_verification");
      if (!result.success) {
        res.status(StatusCodes.BAD_GATEWAY).json(result);
        return;
      }
    }
    res.status(StatusCodes.OK).json({
      success: true,
      message: "If verification is pending, a new code has been sent.",
    });
  } catch (error) {
    console.error("Authentication operation failed: resendOtp");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Failed to resend OTP",
    });
  }
};

// ---------------------------
// 5. Forgot Password
// ---------------------------
export const forgotPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid email",
      });
      return;
    }

    const { email } = parsed.data;
    const user = await User.findOne({ email });
    if (!user || !user.password) {
      res.status(StatusCodes.OK).json({
        success: true,
        message:
          "If an account exists for this email, a reset code has been sent.",
      });
      return;
    }

    const otpRes = await issueOtp(email, "password_reset");
    if (!otpRes.success) {
      res.status(StatusCodes.BAD_GATEWAY).json(otpRes);
      return;
    }

    res.status(StatusCodes.OK).json({
      success: true,
      message:
        "If an account exists for this email, a reset code has been sent.",
    });
  } catch (error) {
    console.error("Authentication operation failed: forgotPassword");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Failed to send password reset code",
    });
  }
};

// ---------------------------
// 6. Reset Password
// ---------------------------
export const resetPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = (
      res.locals.patientMobile ? patientRecovery : resetPasswordSchema
    ).safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid reset request",
        errors: parsed.error.format(),
      });
      return;
    }

    const { email, otp, password } = parsed.data;
    const otpRecord = await consumeOtp(email, otp, "password_reset");
    if (!otpRecord) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid or expired reset code. Please request a new one.",
      });
      return;
    }

    const user = await User.findOne({ email });
    if (!user || !user.password) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: "User account not found",
      });
      return;
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: { password: await bcrypt.hash(password, 10) },
        $inc: { tokenVersion: 1 },
      },
    );
    await Promise.all([
      OTP.deleteMany({ email }),
      MobileSession.deleteMany({ user: user._id }),
    ]);

    res.status(StatusCodes.OK).json({
      success: true,
      message:
        "Password reset successfully. Please sign in with your new password.",
    });
  } catch (error) {
    console.error("Authentication operation failed: resetPassword");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Failed to reset password",
    });
  }
};

// ---------------------------
// 7. Login (Email + Password)
// ---------------------------
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!isDbConnected(res)) return;

    const parsed = (
      res.locals.patientMobile ? patientLogin : loginSchema
    ).safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid email or password format",
      });
      return;
    }

    const { email, password } = parsed.data;

    const user = await User.findOne({ email });
    if (!user || !user.password) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Invalid email or password",
      });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Invalid email or password",
      });
      return;
    }

    if (
      res.locals.patientMobile &&
      ![UserRole.USER, UserRole.PATIENT].includes(user.role)
    ) {
      res
        .status(403)
        .json({ success: false, message: "Use a patient account." });
      return;
    }

    // Require email verification
    if (!user.isEmailVerified) {
      // Re-send OTP automatically
      const otpRes = await issueOtp(email, "email_verification");
      if (!otpRes.success) {
        res.status(StatusCodes.BAD_GATEWAY).json(otpRes);
        return;
      }

      res.status(StatusCodes.FORBIDDEN).json({
        success: false,
        requiresVerification: true,
        message:
          "Email is not verified. A new 6-digit OTP has been sent to your email.",
      });
      return;
    }

    if (res.locals.patientMobile) {
      if (!mobileAllowed(user.id)) {
        res
          .status(503)
          .json({ success: false, message: "Mobile access unavailable." });
        return;
      }
      const session = await startSession(user);
      if (!session) {
        res
          .status(403)
          .json({ success: false, message: "Use a patient account." });
        return;
      }
      await logAudit("user:" + user.id, "Mobile sign-in", "patient-mobile");
      res.json(session);
      return;
    }
    const normalizedRole = normalizeUserRole(user.role);
    const token = generateToken(
      user._id.toString(),
      normalizedRole,
      user.tokenVersion,
    );

    await logAudit(
      `user:${user._id.toString().slice(-6)}`,
      "Successful password login",
      "account",
      "info",
    );

    res.status(StatusCodes.OK).json({
      success: true,
      message: "Logged in successfully",
      token,
      user: serializeAuthUser(user),
    });
  } catch (error) {
    console.error("Authentication operation failed: login");
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "An error occurred during login",
    });
  }
};

// ---------------------------
// 6. Get Current User Profile (/me)
// ---------------------------
export const getMe = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.user) {
      res.status(StatusCodes.UNAUTHORIZED).json({
        success: false,
        message: "Not authenticated",
      });
      return;
    }

    res.status(StatusCodes.OK).json({
      success: true,
      user: req.mobileSessionId
        ? await identity(req.user)
        : serializeAuthUser(req.user),
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Error fetching user profile",
    });
  }
};

// ---------------------------
// 7. Update Phone Number
// ---------------------------
export const updatePhone = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const userId = req.user?._id;
    const parsed = updatePhoneSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid phone number format",
      });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    user.phone = parsed.data.phone;
    await user.save();

    res.status(StatusCodes.OK).json({
      success: true,
      message: "Phone number updated successfully",
      user: serializeAuthUser(user),
    });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Error updating phone number",
    });
  }
};
