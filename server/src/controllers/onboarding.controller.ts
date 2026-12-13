import { patientOnboarding } from "@healos/shared";
import { generateToken } from "../services/auth.service.js";
import { startSession } from "../services/mobile-session.service.js";
import { MobileSession } from "../models/mobile-session.model.js";
import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import {
  ProfessionalProfile,
  ProfileStatus,
  PatientProfile,
  User,
  UserRole,
} from "../models";
import { z } from "zod";
import {
  emitAdminDataChanged,
  emitUserRoleUpdated,
  emitNewOnboardingRequest,
} from "../socket.js";
import { logAudit } from "../utils/audit.js";

const applyOnboardingSchema = z.object({
  requestedRole: z.enum([UserRole.DOCTOR, UserRole.RADIOLOGIST]),
  degree: z.string().min(1, "Degree is required"),
  specialization: z.string().min(1, "Specialization is required"),
  experienceYears: z.number().min(0),
  licenseNumber: z.string().min(1, "License number is required"),
  documentUrls: z.array(z.string()).default([]),
});

const rejectOnboardingSchema = z.object({
  rejectionReason: z
    .string()
    .min(5, "Please provide a detailed rejection reason"),
});

const updatePatientProfileSchema = z.object({
  dob: z.string().optional(),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  bloodGroup: z
    .enum(["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"])
    .optional(),
  emergencyPhone: z.string().optional(),
  emergencyContactName: z.string().optional(),
  allergies: z.array(z.string()).optional(),
  medicalHistory: z.string().optional(),
  bio: z.string().optional(),
  address: z.string().optional(),
  height: z.number().optional(),
  heightUnit: z.enum(["cm", "ft"]).optional(),
  weight: z.number().optional(),
});

// ==========================================
// 1. Patient Profile Onboarding
// ==========================================
export const updatePatientProfile = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const user = req.user!;
    const mobile = Boolean(req.mobileSessionId);
    const parsed = (
      mobile ? patientOnboarding : updatePatientProfileSchema
    ).safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ success: false, message: "Invalid patient profile data" });
      return;
    }
    if (
      !user.isEmailVerified ||
      ![UserRole.USER, UserRole.PATIENT].includes(user.role)
    ) {
      res.status(403).json({
        success: false,
        message: "A verified patient account is required.",
      });
      return;
    }

    // Never upsert a second record when an existing profile is complete.
    // Conditional updates protect against another device finishing setup first.
    const existing = mobile
      ? await PatientProfile.findOne({ user: user._id })
          .select("isComplete")
          .lean()
      : null;
    const profile =
      existing?.isComplete && user.role === UserRole.USER
        ? existing // A previous attempt saved the profile but missed role promotion.
        : await PatientProfile.findOneAndUpdate(
            {
              user: user._id,
              ...(mobile ? { isComplete: { $ne: true } } : {}),
              ...(existing ? { _id: existing._id } : {}),
            },
            { $set: { ...parsed.data, isComplete: true } },
            { upsert: !existing, new: true, runValidators: true },
          );
    if (!profile) {
      res.status(409).json({
        success: false,
        message: "Please check your current profile status.",
      });
      return;
    }
    let account = user;
    let token: string | undefined;
    if (user.role === UserRole.USER) {
      const promoted = await User.findOneAndUpdate(
        { _id: user._id, role: UserRole.USER, tokenVersion: user.tokenVersion },
        { $set: { role: UserRole.PATIENT }, $inc: { tokenVersion: 1 } },
        { new: true },
      );
      if (!promoted) {
        res
          .status(401)
          .json({ success: false, message: "Please sign in again." });
        return;
      }
      account = promoted;
      await MobileSession.deleteMany({
        user: user._id,
        tokenVersion: user.tokenVersion,
      });
      if (!mobile)
        token = generateToken(account.id, account.role, account.tokenVersion);
      emitUserRoleUpdated(account.id, UserRole.PATIENT);
    }
    emitAdminDataChanged(
      ["patients", "users", "roles"],
      "patient_profile_updated",
    );
    await logAudit("user:" + user.id, "Patient profile saved", "self");
    if (mobile) {
      // Replace this device's session, even for an existing incomplete patient.
      await MobileSession.deleteOne({ _id: req.mobileSessionId });
      res.json(await startSession(account));
      return;
    }
    res.json({
      success: true,
      message: "Patient health profile updated successfully",
      profile,
      token,
    });
  } catch (error) {
    if (
      req.mobileSessionId &&
      error instanceof Error &&
      "code" in error &&
      error.code === 11000
    ) {
      res.status(409).json({
        success: false,
        message: "Please check your current profile status.",
      });
      return;
    }
    res
      .status(500)
      .json({ success: false, message: "Unable to update patient profile." });
  }
};

export const getPatientProfile = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const userId = req.user?._id;
    const profile = await PatientProfile.findOne({ user: userId });

    res.status(StatusCodes.OK).json({
      success: true,
      profile: profile || null,
    });
  } catch (error) {
    console.error("Error in getPatientProfile:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while fetching patient profile",
    });
  }
};

// ==========================================
// 2. Clinician / Doctor Role Application
// ==========================================
export const applyForRole = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const userId = req.user?._id;

    const parsed = applyOnboardingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Invalid application data",
        errors: parsed.error.format(),
      });
      return;
    }

    const existingProfile = await ProfessionalProfile.findOne({
      user: userId,
      status: {
        $in: [
          ProfileStatus.PENDING,
          ProfileStatus.UNDER_REVIEW,
          ProfileStatus.APPROVED,
        ],
      },
    });

    if (existingProfile) {
      res.status(StatusCodes.CONFLICT).json({
        success: false,
        message: `You already have an application with status: ${existingProfile.status}`,
        profile: existingProfile,
      });
      return;
    }

    const newProfile = await ProfessionalProfile.create({
      user: userId,
      ...parsed.data,
      status: ProfileStatus.PENDING,
      onboardingStep: 1,
    });

    emitNewOnboardingRequest(newProfile);

    res.status(StatusCodes.CREATED).json({
      success: true,
      message: "Clinician application submitted successfully",
      profile: newProfile,
    });
  } catch (error) {
    console.error("Error in applyForRole:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while applying for role",
    });
  }
};

export const getMyStatus = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const userId = req.user?._id;
    const profile = await ProfessionalProfile.findOne({ user: userId }).sort({
      createdAt: -1,
    });

    res.status(StatusCodes.OK).json({
      success: true,
      profile: profile || null,
    });
  } catch (error) {
    console.error("Error in getMyStatus:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while fetching status",
    });
  }
};

// ==========================================
// 3. Admin Approval Operations
// ==========================================
export const getPendingRequests = async (
  _req: Request,
  res: Response,
): Promise<void> => {
  try {
    const profiles = await ProfessionalProfile.find({
      status: { $in: [ProfileStatus.PENDING, ProfileStatus.UNDER_REVIEW] },
    }).populate("user", "name email phone avatarUrl");

    res.status(StatusCodes.OK).json({
      success: true,
      count: profiles.length,
      profiles,
    });
  } catch (error) {
    console.error("Error in getPendingRequests:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while fetching pending requests",
    });
  }
};

export const approveRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { id } = req.params;
    const adminId = req.user?._id;

    const profile = await ProfessionalProfile.findById(id);
    if (!profile) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: "Professional profile not found",
      });
      return;
    }

    if (profile.status === ProfileStatus.APPROVED) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Profile is already approved",
      });
      return;
    }

    profile.status = ProfileStatus.APPROVED;
    profile.reviewedBy = adminId;
    await profile.save();

    const user = await User.findById(profile.user);
    if (user) {
      user.role = profile.requestedRole;
      user.tokenVersion = (user.tokenVersion ?? 0) + 1;
      await user.save();
      emitUserRoleUpdated(user._id.toString(), profile.requestedRole);
    }

    emitAdminDataChanged(
      ["approvals", "staff", "users", "roles"],
      "onboarding_approved",
    );

    const actor = req.user?.id ? `admin:${req.user.id.slice(-6)}` : "system";
    await logAudit(
      actor,
      `Approved professional profile`,
      `user:${profile.user.toString().slice(-6)}`,
      "info",
    );

    res.status(StatusCodes.OK).json({
      success: true,
      message: `Profile approved. User role upgraded to ${profile.requestedRole}`,
      profile,
    });
  } catch (error) {
    console.error("Error in approveRequest:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while approving request",
    });
  }
};

export const rejectRequest = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    const { id } = req.params;
    const adminId = req.user?._id;

    const parsed = rejectOnboardingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(StatusCodes.BAD_REQUEST).json({
        success: false,
        message: "Rejection reason is required",
        errors: parsed.error.format(),
      });
      return;
    }

    const profile = await ProfessionalProfile.findById(id);
    if (!profile) {
      res.status(StatusCodes.NOT_FOUND).json({
        success: false,
        message: "Professional profile not found",
      });
      return;
    }

    profile.status = ProfileStatus.REJECTED;
    profile.rejectionReason = parsed.data.rejectionReason;
    profile.reviewedBy = adminId;
    await profile.save();

    emitAdminDataChanged(["approvals", "staff"], "onboarding_rejected");

    const actor = req.user?.id ? `admin:${req.user.id.slice(-6)}` : "system";
    await logAudit(
      actor,
      `Rejected professional profile`,
      `user:${profile.user.toString().slice(-6)}`,
      "warn",
    );

    res.status(StatusCodes.OK).json({
      success: true,
      message: "Application rejected with reason",
      profile,
    });
  } catch (error) {
    console.error("Error in rejectRequest:", error);
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: "Server error while rejecting request",
    });
  }
};
