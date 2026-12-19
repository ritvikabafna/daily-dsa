import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../src/models/User.js";
import SignupOtp from "../src/models/SignupOtp.js";
import {
  issueSignupOtp,
  verifySignupOtp,
  OTP_MAX_ATTEMPTS,
} from "../src/lib/signupOtp.js";
import { getGmailConfig } from "../src/lib/mailer.js";

const MONGODB_URI = process.env.MONGODB_URI;

describe("Signup Email OTP Verification Tests", () => {
  const testEmail = `signup_otp_${Date.now()}@example.com`;
  const testPassword = "SecurePassword123!";
  let createdUserId = null;

  before(async () => {
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(MONGODB_URI);
    }
  });

  after(async () => {
    await SignupOtp.deleteMany({ email: testEmail });
    if (createdUserId) {
      await User.findByIdAndDelete(createdUserId);
    }
    await mongoose.disconnect();
  });

  it("should require GMAIL_USER and GMAIL_APP_PASSWORD when Gmail SMTP is not configured", () => {
    const origUser = process.env.GMAIL_USER;
    const origPass = process.env.GMAIL_APP_PASSWORD;
    delete process.env.GMAIL_USER;
    delete process.env.GMAIL_APP_PASSWORD;

    assert.throws(
      () => getGmailConfig(),
      (err) => err.isEmailConfig === true
    );

    if (origUser !== undefined) process.env.GMAIL_USER = origUser;
    if (origPass !== undefined) process.env.GMAIL_APP_PASSWORD = origPass;
  });

  it("should hash OTP and password, enforce 60s cooldown, and create user only after OTP verification", async () => {
    let sentOtp = null;
    const passwordHash = await bcrypt.hash(testPassword, 10);

    const issueRes = await issueSignupOtp({
      email: testEmail,
      name: "Gmail OTP User",
      passwordHash,
      sendEmailFn: async ({ otp }) => {
        sentOtp = otp;
      },
    });

    assert.equal(issueRes.ok, true);
    assert.match(sentOtp, /^\d{6}$/);

    // User must not exist prior to verification
    const userBefore = await User.findOne({ email: testEmail });
    assert.equal(userBefore, null);

    // OTP in DB must be hashed, not plaintext
    const otpDoc = await SignupOtp.findOne({ email: testEmail });
    assert.ok(otpDoc);
    assert.notEqual(otpDoc.otpHash, sentOtp);
    assert.notEqual(otpDoc.passwordHash, testPassword);

    // Immediate resend must be blocked by 60s cooldown
    const resendBlocked = await issueSignupOtp({
      email: testEmail,
      name: "Gmail OTP User",
      passwordHash,
      sendEmailFn: async () => {
        throw new Error("Should not send email during cooldown");
      },
    });
    assert.equal(resendBlocked.ok, false);
    assert.equal(resendBlocked.status, 429);

    // Wrong OTP fails
    const wrongOtp = sentOtp === "000000" ? "111111" : "000000";
    const badVerify = await verifySignupOtp({ email: testEmail, otp: wrongOtp });
    assert.equal(badVerify.ok, false);
    assert.equal(badVerify.attemptsRemaining, OTP_MAX_ATTEMPTS - 1);

    // Correct OTP succeeds and creates user
    const goodVerify = await verifySignupOtp({ email: testEmail, otp: sentOtp });
    assert.equal(goodVerify.ok, true);

    const user = await User.create({
      name: goodVerify.record.name,
      email: testEmail,
      password: goodVerify.record.passwordHash,
    });
    createdUserId = user._id.toString();
    await SignupOtp.deleteOne({ _id: goodVerify.record._id });

    assert.equal(await bcrypt.compare(testPassword, user.password), true);
  });

  it("should reject expired OTPs after 5 minutes", async () => {
    const expiredOtp = "739201";
    const otpHash = await bcrypt.hash(expiredOtp, 10);

    await SignupOtp.findOneAndUpdate(
      { email: testEmail },
      {
        $set: {
          email: testEmail,
          name: "Expired Tester",
          passwordHash: await bcrypt.hash(testPassword, 10),
          otpHash,
          expiresAt: new Date(Date.now() - 1000),
          attempts: 0,
          resendCount: 1,
          windowStartedAt: new Date(),
          lastSentAt: new Date(Date.now() - 120000),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    const res = await verifySignupOtp({ email: testEmail, otp: expiredOtp });
    assert.equal(res.ok, false);
    assert.equal(res.expired, true);
  });
});
