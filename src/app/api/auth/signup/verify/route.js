import connectDB from "../../../../../lib/mongodb";
import User from "../../../../../models/User";
import SignupOtp from "../../../../../models/SignupOtp";
import { otpVerifyLimiter, getClientIp } from "../../../../../lib/rateLimit";
import { verifySignupOtp } from "../../../../../lib/signupOtp";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request) {
  try {
    const ip = getClientIp(request);
    const rateCheck = otpVerifyLimiter.check(ip);

    if (!rateCheck.allowed) {
      return Response.json(
        {
          success: false,
          message: `Too many verification attempts. Please try again in ${rateCheck.resetInSeconds} seconds.`,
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

    const { email, otp } = body || {};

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
      console.error("Database connection failure during OTP verification:", dbErr.message);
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

    const verification = await verifySignupOtp({
      email: sanitizedEmail,
      otp,
    });

    if (!verification.ok) {
      return Response.json(
        {
          success: false,
          message: verification.message,
          attemptsRemaining: verification.attemptsRemaining,
          expired: verification.expired || false,
          locked: verification.locked || false,
        },
        { status: verification.status }
      );
    }

    const { record } = verification;

    let user;
    try {
      user = await User.create({
        name: record.name,
        email: sanitizedEmail,
        password: record.passwordHash,
      });
    } catch (createErr) {
      if (createErr?.code === 11000) {
        return Response.json(
          { success: false, message: "An account with this email already exists." },
          { status: 409 }
        );
      }
      throw createErr;
    }

    await SignupOtp.deleteOne({ _id: record._id });

    return Response.json(
      {
        success: true,
        message: "Email verified and account created successfully.",
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Signup OTP verify error:", error);
    return Response.json(
      {
        success: false,
        message: "An unexpected error occurred during email verification.",
      },
      { status: 500 }
    );
  }
}
