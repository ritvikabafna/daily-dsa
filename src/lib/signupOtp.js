import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import SignupOtp from "../models/SignupOtp.js";
import { sendSignupOtpEmail } from "./mailer.js";

export const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
export const OTP_RESEND_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const OTP_MAX_RESENDS_PER_WINDOW = 5;
export const OTP_MAX_ATTEMPTS = 5;

export function generateOtpCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, "0");
}

export function isValidOtpCode(otp) {
  return typeof otp === "string" && /^\d{6}$/.test(otp.trim());
}

export async function issueSignupOtp({
  email,
  name,
  passwordHash,
  sendEmailFn = sendSignupOtpEmail,
}) {
  const now = Date.now();
  const existing = await SignupOtp.findOne({ email });

  let nextResendCount = 1;
  let nextWindowStart = new Date(now);

  if (existing) {
    const msSinceLastSend = now - new Date(existing.lastSentAt).getTime();
    if (msSinceLastSend < OTP_RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((OTP_RESEND_COOLDOWN_MS - msSinceLastSend) / 1000)
      );
      return {
        ok: false,
        status: 429,
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds} seconds before requesting a new code.`,
      };
    }

    const windowAge = now - new Date(existing.windowStartedAt).getTime();
    if (windowAge < OTP_RESEND_WINDOW_MS) {
      if (existing.resendCount >= OTP_MAX_RESENDS_PER_WINDOW) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((OTP_RESEND_WINDOW_MS - windowAge) / 1000)
        );
        return {
          ok: false,
          status: 429,
          retryAfterSeconds,
          message: `Too many OTP requests. Please try again in ${Math.ceil(
            retryAfterSeconds / 60
          )} minute(s).`,
        };
      }
      nextResendCount = existing.resendCount + 1;
      nextWindowStart = existing.windowStartedAt;
    }
  }

  const otp = generateOtpCode();
  const otpHash = await bcrypt.hash(otp, 10);

  await sendEmailFn({ to: email, name, otp });

  await SignupOtp.findOneAndUpdate(
    { email },
    {
      $set: {
        email,
        name,
        passwordHash,
        otpHash,
        expiresAt: new Date(now + OTP_EXPIRY_MS),
        attempts: 0,
        resendCount: nextResendCount,
        windowStartedAt: nextWindowStart,
        lastSentAt: new Date(now),
      },
    },
    { upsert: true, returnDocument: "after" }
  );

  return {
    ok: true,
    cooldownSeconds: Math.ceil(OTP_RESEND_COOLDOWN_MS / 1000),
    expiresInSeconds: Math.ceil(OTP_EXPIRY_MS / 1000),
  };
}

export async function verifySignupOtp({ email, otp }) {
  if (!isValidOtpCode(otp)) {
    return {
      ok: false,
      status: 400,
      message: "Please enter a valid 6-digit verification code.",
    };
  }

  const record = await SignupOtp.findOne({ email });
  if (!record) {
    return {
      ok: false,
      status: 400,
      message: "No active verification code found. Please register again.",
    };
  }

  if (new Date(record.expiresAt).getTime() <= Date.now()) {
    return {
      ok: false,
      status: 400,
      expired: true,
      message: "Verification code has expired. Please request a new code.",
    };
  }

  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      locked: true,
      message: "Too many incorrect attempts. Please request a new verification code.",
    };
  }

  const isMatch = await bcrypt.compare(otp.trim(), record.otpHash);
  if (!isMatch) {
    const nextAttempts = record.attempts + 1;
    record.attempts = nextAttempts;
    await record.save();

    const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
    return {
      ok: false,
      status: 400,
      attemptsRemaining: remaining,
      message:
        remaining > 0
          ? `Invalid verification code. ${remaining} attempt${
              remaining === 1 ? "" : "s"
            } remaining.`
          : "Too many incorrect attempts. Please request a new verification code.",
    };
  }

  return {
    ok: true,
    record,
  };
}
