// ============================================
// HealOS Server — Environment Configuration
// ============================================
import dotenv from "dotenv";
import fs from "fs";
import path from "path";

const cwd = process.cwd();
const serverRoot =
  path.basename(cwd) === "server" ? cwd : path.join(cwd, "server");
const repoRoot = fs.existsSync(path.join(serverRoot, "package.json"))
  ? path.dirname(serverRoot)
  : cwd;
if (process.env.NODE_ENV !== "test") {
  const originalEnvKeys = new Set(Object.keys(process.env));

  dotenv.config({ path: path.join(repoRoot, ".env") });

  const serverEnv = dotenv.config({ path: path.join(serverRoot, ".env") });
  if (serverEnv.parsed) {
    for (const [key, value] of Object.entries(serverEnv.parsed)) {
      if (!originalEnvKeys.has(key)) {
        process.env[key] = value;
      }
    }
  }
}
import { z } from "zod";

const DEFAULT_MONGO_URI = "mongodb://127.0.0.1:27017/healos";
const DEV_JWT_SECRET = "dev-jwt-secret-change-in-production";
const DEV_REFRESH_SECRET = "dev-refresh-secret-change-in-production";

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    PORT: z.coerce.number().default(5001),
    DEV_WEB_ORIGIN: z
      .string()
      .url()
      .refine((value) => {
        try {
          const url = new URL(value);
          return url.protocol === "https:" && url.origin === value;
        } catch {
          return false;
        }
      }, "Use a single HTTPS web origin without a trailing slash")
      .optional(),
    CLIENT_URL: z.string().default("http://localhost:3000"),

    // MongoDB
    MONGODB_URI: z.string().default(DEFAULT_MONGO_URI),

    // Redis
    REDIS_URL: z.string().default("redis://localhost:6379"),

    // JWT
    JWT_SECRET: z.string().default(DEV_JWT_SECRET),
    MOBILE_MESSAGE_KEY: z
      .string()
      .regex(/^[a-f0-9]{64}$/i)
      .optional(),
    MOBILE_GOOGLE_WEB_CLIENT_ID: z
      .string()
      .regex(/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/)
      .optional(),
    EXPO_ACCESS_TOKEN: z.string().trim().min(1).optional(),
    MOBILE_ANDROID_MIN_BUILD: z.coerce.number().int().positive().default(1),
    MOBILE_ANDROID_LATEST_BUILD: z.coerce.number().int().positive().default(1),
    MOBILE_PUSH: z.enum(["on", "off"]).default("off"),
    MOBILE_ACCESS: z.enum(["off", "pilot", "all"]).optional(),
    MOBILE_PILOT_IDS: z
      .string()
      .default("")
      .refine(
        (v) =>
          v === "" ||
          v.split(",").every((id) => /^[a-f0-9]{24}$/.test(id.trim())),
        "Expected comma-separated user IDs",
      ),
    MOBILE_SESSION_DAYS: z.coerce.number().int().min(1).max(90).default(30),
    JWT_EXPIRES_IN: z.string().default("7d"),
    JWT_REFRESH_SECRET: z.string().default(DEV_REFRESH_SECRET),
    JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),

    // Server-to-server auth
    AUTH_SYNC_SECRET: z.string().optional(),
    ADMIN_EMAIL: z.string().optional(),

    // Razorpay
    MOBILE_VIDEO: z.enum(["off", "pilot", "on"]).default("off"),
    MOBILE_VIDEO_STUN_URL: z
      .string()
      .max(256)
      .regex(/^stuns?:[^\s]+$/)
      .optional(),
    MOBILE_VIDEO_TURN_URL: z
      .string()
      .max(256)
      .regex(/^turns?:[^\s]+$/)
      .optional(),
    MOBILE_VIDEO_TURN_SECRET: z.string().min(16).optional(),
    MOBILE_CHECKOUT: z.enum(["off", "sandbox", "live"]).default("off"),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),

    // Cloudinary
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),

    // Email
    SMTP_HOST: z.string().default("smtp.gmail.com"),
    SMTP_PORT: z.coerce.number().default(587),
    SMTP_USER: z.string().optional(),
    SMTP_PASS: z.string().optional(),
    GMAIL_CLIENT_ID: z.string().optional(),
    GMAIL_CLIENT_SECRET: z.string().optional(),
    GMAIL_REFRESH_TOKEN: z.string().optional(),
    GMAIL_USER: z.string().optional(),
    GMAIL_FROM: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().default("HealOS <noreply@healos.com>"),
  })
  .superRefine((env, ctx) => {
    if (env.MOBILE_ANDROID_MIN_BUILD > env.MOBILE_ANDROID_LATEST_BUILD)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["MOBILE_ANDROID_MIN_BUILD"],
        message: "Minimum cannot exceed the latest published build.",
      });
    if (env.NODE_ENV !== "production") return;

    if (
      env.JWT_SECRET === DEV_JWT_SECRET ||
      env.JWT_SECRET === "your-super-secret-jwt-key-change-this" ||
      env.JWT_SECRET.length < 32
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_SECRET"],
        message: "JWT_SECRET must be set to a strong production secret.",
      });
    }

    if (
      env.JWT_REFRESH_SECRET === DEV_REFRESH_SECRET ||
      env.JWT_REFRESH_SECRET === "your-refresh-token-secret-change-this" ||
      env.JWT_REFRESH_SECRET === env.JWT_SECRET ||
      env.JWT_REFRESH_SECRET.length < 32
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message:
          "JWT_REFRESH_SECRET must be strong and different from JWT_SECRET.",
      });
    }

    if (!env.AUTH_SYNC_SECRET || env.AUTH_SYNC_SECRET.length < 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["AUTH_SYNC_SECRET"],
        message:
          "AUTH_SYNC_SECRET must be set for production Google auth sync.",
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("❌ Invalid environment variables:");
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const envConfig = parsed.data;
export type EnvConfig = z.infer<typeof envSchema>;
