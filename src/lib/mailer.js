import nodemailer from "nodemailer";

export function getGmailConfig() {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "");

  if (!user || !pass) {
    const err = new Error(
      "Gmail SMTP is not configured: GMAIL_USER and GMAIL_APP_PASSWORD must be set in environment variables."
    );
    err.isEmailConfig = true;
    throw err;
  }

  const from = process.env.GMAIL_FROM?.trim() || `Daily DSA <${user}>`;
  return { user, pass, from };
}

export function createGmailTransporter() {
  const { user, pass } = getGmailConfig();
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user,
      pass,
    },
  });
}

export async function sendSignupOtpEmail({ to, name, otp }) {
  const { from } = getGmailConfig();
  const transporter = createGmailTransporter();

  const greeting = name ? `Hi ${name},` : "Hi there,";
  const text = `${greeting}\n\nYour Daily DSA signup verification code is: ${otp}\n\nThis code expires in 5 minutes.\nIf you did not request this, you can safely ignore this email.`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; background: #f8fafc; color: #0f172a;">
      <div style="background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px;">
        <div style="font-size: 18px; font-weight: 700; color: #4f46e5; margin-bottom: 14px;">⚡ Daily DSA</div>
        <h2 style="margin: 0 0 10px 0; font-size: 20px; color: #0f172a;">Verify your email address</h2>
        <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 12px 0;">${greeting}</p>
        <p style="font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px 0;">
          Enter this 6-digit verification code to complete your Daily DSA account registration:
        </p>
        <div style="background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 10px; padding: 18px; text-align: center; margin-bottom: 20px;">
          <span style="font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #312e81; font-family: monospace;">${otp}</span>
        </div>
        <p style="font-size: 13px; color: #64748b; margin: 0 0 6px 0;">
          This code expires in <strong>5 minutes</strong>.
        </p>
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">
          If you didn't request this code, please ignore this email.
        </p>
      </div>
    </div>
  `;

  try {
    return await transporter.sendMail({
      from,
      to,
      subject: "Your Daily DSA verification code",
      text,
      html,
    });
  } catch (err) {
    const wrapped = new Error(
      err?.message || "Failed to send verification email via Gmail SMTP."
    );
    wrapped.isEmailSendFailure = true;
    throw wrapped;
  }
}
