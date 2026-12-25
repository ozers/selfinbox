import { appUrl } from "../lib/config.js";
import { sendMessage } from "../lib/mime.js";

/**
 * Send a plain-text system mail. Throws on failure so callers can decide
 * whether the user needs to know.
 */
async function sendSystemMail(to: string, subject: string, text: string): Promise<void> {
  // Local development without AWS: log metadata only, never the body — it
  // carries reset and verification links.
  if (!process.env.AWS_ACCESS_KEY_ID && process.env.NODE_ENV !== "production") {
    console.log(`[system-mail] AWS not configured, not sending "${subject}"`);
    return;
  }
  const address = process.env.FROM_EMAIL;
  if (!address) throw new Error("FROM_EMAIL env var is not set — cannot send system mail");
  await sendMessage({ from: { name: null, address }, to: [to], subject, text });
}

export function sendVerificationMail(to: string, token: string): Promise<void> {
  return sendSystemMail(
    to,
    "Verify your email",
    `Welcome!\n\nVerify your email address:\n${appUrl()}/verify-email?token=${token}\n\nThis link expires in 24 hours.`,
  );
}

export function sendPasswordResetMail(to: string, token: string): Promise<void> {
  return sendSystemMail(
    to,
    "Reset your password",
    `You requested a password reset.\n\nReset your password:\n${appUrl()}/reset-password?token=${token}\n\n` +
      `This link expires in 1 hour. If you didn't request this, ignore this email.`,
  );
}

export function sendForwardingConfirmationMail(to: string, token: string, sourceAddress: string): Promise<void> {
  return sendSystemMail(
    to,
    "Confirm email forwarding",
    `Someone (or you) added this address as a forwarding destination for ${sourceAddress}.\n\n` +
      `Confirm by visiting:\n${appUrl()}/confirm-forwarding?token=${token}\n\n` +
      `If you did not request this, ignore this email — forwarding will not start without confirmation.\n\n` +
      `This link expires in 24 hours.`,
  );
}
