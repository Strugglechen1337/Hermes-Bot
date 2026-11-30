import type { ApprovalDto } from "./hermesApi";

/** The message that goes into the bot's chat as the user's own words once a request is decided. */
export function approvalReplyText(approval: Pick<ApprovalDto, "title">, decision: "approve" | "decline"): string {
  return decision === "approve" ? `✅ Freigegeben: ${approval.title}` : `❌ Abgelehnt: ${approval.title}`;
}

/** Open requests, oldest first, so the one waiting longest is shown first. */
export function pendingApprovals(list: ApprovalDto[]): ApprovalDto[] {
  return list.filter((a) => a.status === "pending").sort((a, b) => a.createdAt - b.createdAt);
}
