import { prisma } from "@/lib/db";
import { DASHBOARD_NAME } from "@/lib/brand";
import { escapeHtml, layout, sendEmail } from "@/lib/email/send";

/** Who gets reports and connection alerts: the recipients entered under Settings. */
export async function notificationEmails(): Promise<string[]> {
  const row = await prisma.workspace.findUnique({ where: { id: 1 }, select: { reportRecipients: true } });
  return [...new Set((row?.reportRecipients ?? "").split(",").map((e) => e.trim()).filter(Boolean))];
}

function baseUrl() {
  return (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

export async function sendReconnectAlert(channelName: string, platform: string) {
  const to = await notificationEmails();
  if (!to.length) return;
  const url = `${baseUrl()}/sync`;
  await sendEmail({
    to,
    subject: `${DASHBOARD_NAME}: reconnect ${channelName} (${platform})`,
    text: `The connection for ${channelName} (${platform}) has expired or was revoked, so new data is not being fetched. Reconnect it here: ${url}`,
    html: layout(
      "Reconnect needed",
      `<p>The connection for <strong>${escapeHtml(channelName)}</strong> (${escapeHtml(platform)}) has expired or was revoked, so new data is not being fetched.</p>`,
      { label: "Reconnect now", url }
    ),
  });
}

export async function sendExpiryWarning(channelName: string, platform: string, expiresAt: Date) {
  const to = await notificationEmails();
  if (!to.length) return;
  const url = `${baseUrl()}/sync`;
  const when = expiresAt.toISOString().slice(0, 10);
  await sendEmail({
    to,
    subject: `${DASHBOARD_NAME}: ${channelName} access expires on ${when}`,
    text: `The access token for ${channelName} (${platform}) expires on ${when}. Reconnect before then to avoid a gap in data: ${url}`,
    html: layout(
      "Access expires soon",
      `<p>The access token for <strong>${escapeHtml(channelName)}</strong> (${escapeHtml(platform)}) expires on <strong>${escapeHtml(when)}</strong>. Reconnect before then to avoid a gap in data.</p>`,
      { label: "Review connections", url }
    ),
  });
}
