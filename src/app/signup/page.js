"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ThemeToggle from "../components/ThemeToggle";

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function SignupPage() {
  const router = useRouter();

  const [step, setStep] = useState("form"); // "form" | "otp"
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });

  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [expiryRemaining, setExpiryRemaining] = useState(0);
  const [resending, setResending] = useState(false);
  const [otpError, setOtpError] = useState(false);
  const otpRefs = useRef([]);

  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (step !== "otp") return;
    if (resendCooldown <= 0 && expiryRemaining <= 0) return;

    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setExpiryRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [step, resendCooldown, expiryRemaining]);

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (formData.password !== formData.confirmPassword) {
      setIsSuccess(false);
      setMessage("Passwords do not match. Please verify both fields.");
      return;
    }

    if (formData.password.length < 6) {
      setIsSuccess(false);
      setMessage("Password must be at least 6 characters long.");
      return;
    }

    setLoading(true);
    setMessage("");
    setIsSuccess(false);

    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: formData.name,
          email: formData.email,
          password: formData.password,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setIsSuccess(false);
        setMessage(data.message || "Failed to send verification code.");
        return;
      }

      setVerifiedEmail(data.email || formData.email.trim().toLowerCase());
      setOtp("");
      setOtpError(false);
      setResendCooldown(data.cooldownSeconds || 60);
      setExpiryRemaining(data.expiresInSeconds || 300);
      setIsSuccess(true);
      setMessage(data.message || "A 6-digit verification code has been sent to your email.");
      setStep("otp");
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch (error) {
      console.error("Signup frontend error:", error);
      setIsSuccess(false);
      setMessage("Unable to reach authentication service. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const digits = Array.from({ length: 6 }, (_, i) => otp[i] || "");

  const updateOtpDigit = (index, val) => {
    const next = [...digits];
    next[index] = val;
    setOtp(next.join(""));
    if (otpError) setOtpError(false);
  };

  const handleOtpChange = (index, e) => {
    const raw = e.target.value.replace(/\D/g, "");
    if (!raw) {
      updateOtpDigit(index, "");
      return;
    }

    if (raw.length > 1) {
      const next = [...digits];
      for (let offset = 0; offset < raw.length && index + offset < 6; offset++) {
        next[index + offset] = raw[offset];
      }
      setOtp(next.join(""));
      if (otpError) setOtpError(false);
      const focusIdx = Math.min(5, index + raw.length);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    updateOtpDigit(index, raw[0]);
    if (index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        e.preventDefault();
        updateOtpDigit(index, "");
      } else if (index > 0) {
        e.preventDefault();
        updateOtpDigit(index - 1, "");
        otpRefs.current[index - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      otpRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      e.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData("text") || "")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (!pasted) return;
    setOtp(pasted);
    if (otpError) setOtpError(false);
    otpRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setOtpError(true);
      setIsSuccess(false);
      setMessage("Please enter the complete 6-digit verification code.");
      return;
    }

    setLoading(true);
    setMessage("");
    setIsSuccess(false);
    setOtpError(false);

    try {
      const response = await fetch("/api/auth/signup/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: verifiedEmail,
          otp,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        setOtpError(true);
        setIsSuccess(false);
        setMessage(data.message || "Invalid verification code.");
        return;
      }

      setIsSuccess(true);
      setMessage("✓ Email verified and account created! Redirecting to login...");

      setTimeout(() => {
        router.push("/login");
      }, 1200);
    } catch (error) {
      console.error("OTP verify frontend error:", error);
      setOtpError(true);
      setIsSuccess(false);
      setMessage("Unable to reach verification service. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || resending || loading) return;

    setResending(true);
    setMessage("");
    setIsSuccess(false);
    setOtpError(false);

    try {
      const response = await fetch("/api/auth/signup/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: verifiedEmail }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
          setResendCooldown(data.retryAfterSeconds);
        }
        setIsSuccess(false);
        setMessage(data.message || "Failed to resend verification code.");
        return;
      }

      setOtp("");
      setResendCooldown(data.cooldownSeconds || 60);
      setExpiryRemaining(data.expiresInSeconds || 300);
      setIsSuccess(true);
      setMessage(data.message || "A new 6-digit verification code has been sent.");
      setTimeout(() => otpRefs.current[0]?.focus(), 50);
    } catch {
      setIsSuccess(false);
      setMessage("Unable to reach verification service. Please try again.");
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="auth-wrapper">
      {/* Top Header Bar */}
      <header className="auth-navbar">
        <Link href="/" className="auth-brand">
          <span className="auth-brand-bolt">⚡</span>
          <span className="auth-brand-text">Daily DSA</span>
        </Link>
        <div className="auth-nav-actions">
          <Link href="/problems" className="auth-nav-link">
            ← Explore Problems
          </Link>
          <ThemeToggle />
        </div>
      </header>

      {/* Main Centered Auth Card */}
      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-card-glow-bar" />

          <div className="auth-card-header">
            <div className="auth-avatar-icon">
              <span>{step === "otp" ? "📩" : "🚀"}</span>
            </div>
            <h1 className="auth-title">
              {step === "otp" ? "Verify Your Email" : "Create Account"}
            </h1>
            <p className="auth-subtitle">
              {step === "otp"
                ? "Enter the 6-digit verification code sent to your inbox to activate your account."
                : "Join thousands of developers solving daily algorithmic challenges."}
            </p>
          </div>

          {message && (
            <div
              className={`auth-alert ${
                isSuccess ? "auth-alert-success" : "auth-alert-error"
              }`}
              role="alert"
            >
              <span className="alert-icon">{isSuccess ? "✓" : "⚠️"}</span>
              <span>{message}</span>
            </div>
          )}

          {step === "form" ? (
            <form onSubmit={handleSubmit} className="auth-form" noValidate>
              <div className="auth-form-group">
                <label htmlFor="signup-name" className="auth-label">
                  Full Name
                </label>
                <div className="auth-input-wrapper">
                  <span className="auth-input-icon">👤</span>
                  <input
                    id="signup-name"
                    type="text"
                    name="name"
                    className="auth-input"
                    placeholder="e.g. Alex Chen"
                    value={formData.name}
                    onChange={handleChange}
                    autoComplete="name"
                    required
                  />
                </div>
              </div>

              <div className="auth-form-group">
                <label htmlFor="signup-email" className="auth-label">
                  Email Address
                </label>
                <div className="auth-input-wrapper">
                  <span className="auth-input-icon">✉️</span>
                  <input
                    id="signup-email"
                    type="email"
                    name="email"
                    className="auth-input"
                    placeholder="name@example.com"
                    value={formData.email}
                    onChange={handleChange}
                    autoComplete="email"
                    required
                  />
                </div>
              </div>

              <div className="auth-form-group">
                <label htmlFor="signup-password" className="auth-label">
                  Password
                </label>
                <div className="auth-input-wrapper">
                  <span className="auth-input-icon">🔒</span>
                  <input
                    id="signup-password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    className="auth-input with-toggle"
                    placeholder="At least 6 characters"
                    value={formData.password}
                    onChange={handleChange}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="auth-password-toggle-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? "👁️" : "🙈"}
                  </button>
                </div>
              </div>

              <div className="auth-form-group">
                <label htmlFor="signup-confirmPassword" className="auth-label">
                  Confirm Password
                </label>
                <div className="auth-input-wrapper">
                  <span className="auth-input-icon">🔒</span>
                  <input
                    id="signup-confirmPassword"
                    type={showPassword ? "text" : "password"}
                    name="confirmPassword"
                    className="auth-input"
                    placeholder="Re-enter your password"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    autoComplete="new-password"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={
                  loading ||
                  !formData.name.trim() ||
                  !formData.email.trim() ||
                  !formData.password.trim() ||
                  !formData.confirmPassword.trim()
                }
              >
                {loading ? (
                  <>
                    <span className="auth-spinner" />
                    <span>Sending Verification Code...</span>
                  </>
                ) : (
                  <span>Get Started →</span>
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="auth-form" noValidate>
              <div className="otp-email-pill">
                <span>✉️</span>
                <span>{verifiedEmail}</span>
              </div>

              <div className="auth-form-group">
                <label className="auth-label" style={{ textAlign: "center" }}>
                  Enter 6-Digit Verification Code
                </label>
                <div
                  className="otp-input-group"
                  role="group"
                  aria-label="6-digit verification code"
                >
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        otpRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      maxLength={6}
                      value={digit}
                      disabled={loading || resending}
                      onChange={(e) => handleOtpChange(index, e)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      onPaste={handleOtpPaste}
                      onFocus={(e) => e.target.select()}
                      className={`otp-digit-box ${digit ? "filled" : ""} ${
                        otpError ? "error" : ""
                      }`}
                      aria-label={`Digit ${index + 1} of 6`}
                    />
                  ))}
                </div>
              </div>

              <div className="otp-meta-bar">
                <span
                  className={`otp-expiry-badge ${
                    expiryRemaining <= 0 ? "expired" : ""
                  }`}
                >
                  {expiryRemaining > 0
                    ? `Expires in ${formatCountdown(expiryRemaining)}`
                    : "Code expired"}
                </span>

                <button
                  type="button"
                  className="otp-resend-btn"
                  onClick={handleResendOtp}
                  disabled={resendCooldown > 0 || resending || loading}
                >
                  {resending
                    ? "Sending..."
                    : resendCooldown > 0
                    ? `Resend in ${resendCooldown}s`
                    : "Resend Code"}
                </button>
              </div>

              <button
                type="submit"
                className="auth-submit-btn"
                disabled={
                  loading ||
                  resending ||
                  otp.length !== 6 ||
                  expiryRemaining <= 0
                }
              >
                {loading ? (
                  <>
                    <span className="auth-spinner" />
                    <span>Verifying &amp; Creating Account...</span>
                  </>
                ) : (
                  <span>Verify &amp; Create Account →</span>
                )}
              </button>

              <button
                type="button"
                className="auth-link-btn"
                onClick={() => {
                  setStep("form");
                  setMessage("");
                  setIsSuccess(false);
                }}
                disabled={loading || resending}
              >
                ← Edit registration details
              </button>
            </form>
          )}

          <div className="auth-card-footer">
            <p className="auth-switch-text">
              Already have an account?{" "}
              <Link href="/login" className="auth-switch-link">
                Sign In
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
