import connectDB from "../../../../../lib/mongodb";
import User from "../../../../../models/User";
import SignupOtp from "../../../../../models/SignupOtp";
import { otpResendLimiter, getClientIp } from "../../../../../lib/rateLimit";
import { issueSignupOtp } from "../../../../../lib/signupOtp";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request) {
  try {
    const ip = getClientIp(request);
    const rateCheck = otpResendLimiter.check(ip);

    if (!rateCheck.allowed) {
      return Response.json(
        {
          success: false,
          message: `Too many OTP resend requests. Please try again in ${rateCheck.resetInSeconds} seconds.`,
          retryAfterSeconds: rateCheck.resetInSeconds,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateCheck.resetInSeconds),
          },
        }
      );
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { success: false, message: "Invalid JSON payload." },
        { status: 400 }
      );
    }

    const { email } = body || {};

    if (
      typeof email !== "string" ||
      email.length > 255 ||
      !EMAIL_REGEX.test(email.trim())
    ) {
      return Response.json(
        { success: false, message: "Please provide a valid email address." },
        { status: 400 }
      );
    }

    const sanitizedEmail = email.trim().toLowerCase();

    try {
      await connectDB();
    } catch (dbErr) {
      console.error("Database connection failure during OTP resend:", dbErr.message);
      return Response.json(
        {
          success: false,
          message: "Database service temporarily unavailable. Please try again shortly.",
        },
        { status: 503 }
      );
    }

    const existingUser = await User.findOne({ email: sanitizedEmail });
    if (existingUser) {
      return Response.json(
        { success: false, message: "An account with this email already exists." },
        { status: 409 }
      );
    }

    const pending = await SignupOtp.findOne({ email: sanitizedEmail });
    if (!pending) {
      return Response.json(
        {
          success: false,
          message: "Signup session expired. Please submit the registration form again.",
        },
        { status: 400 }
      );
    }

    const otpResult = await issueSignupOtp({
      email: sanitizedEmail,
      name: pending.name,
      passwordHash: pending.passwordHash,
    });

    if (!otpResult.ok) {
      return Response.json(
        {
          success: false,
          message: otpResult.message,
          retryAfterSeconds: otpResult.retryAfterSeconds,
        },
        {
          status: otpResult.status,
          headers: {
            "Retry-After": String(otpResult.retryAfterSeconds),
          },
        }
      );
    }

    return Response.json({
      success: true,
      cooldownSeconds: otpResult.cooldownSeconds,
      expiresInSeconds: otpResult.expiresInSeconds,
      message: "A new 6-digit verification code has been sent to your email.",
    });
  } catch (error) {
    if (error?.isEmailConfig) {
      return Response.json(
        { success: false, message: error.message },
        { status: 503 }
      );
    }

    if (error?.isEmailSendFailure) {
      return Response.json(
        {
          success: false,
          message: "Failed to send verification email. Please try again shortly.",
        },
        { status: 502 }
      );
    }

    console.error("Signup OTP resend error:", error);
    return Response.json(
      {
        success: false,
        message: "An unexpected error occurred while resending the verification code.",
      },
      { status: 500 }
    );
  }
}
