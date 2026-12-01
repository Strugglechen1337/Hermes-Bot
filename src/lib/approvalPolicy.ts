import type { HermesPendingApproval } from "../../shared/types";

const AUTO_APPROVE_STORAGE_KEY = "hermes-pocket.autoApproveSafe";

export function loadAutoApproveSafe(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_APPROVE_STORAGE_KEY);
    if (raw === null) return true; // Default ON per user preference (except mail & deletions)
    return raw === "true";
  } catch {
    return true;
  }
}

export function saveAutoApproveSafe(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_APPROVE_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

// Protects outgoing/mutating email actions (sending, replying, forwarding, deleting,
// moving, SMTP) while allowing harmless read-only inbox/IMAP checks automatically.
const MAIL_WRITE_ACTION_RE =
  /\b(send_email|reply_email|forward_email|delete_email|move_email|trash_email|mark_email|compose_email|draft_email|sendmail|mailx|smtp)\b|\b(?:e-?mails?|mails?|nachricht(?:en)?|postfach|gmail|outlook)\b[^.\n]{0,40}\b(?:senden|versenden|abschicken|beantworten|antworten|weiterleiten|löschen|loeschen|entfernen|verschieben|sortieren|archivieren|send|reply|forward|delete|trash|move)\b|\b(?:senden|versenden|abschicken|beantworten|weiterleiten|löschen|loeschen|send|reply|forward|delete|trash)\b[^.\n]{0,40}\b(?:e-?mails?|mails?|gmail|outlook|postfach)\b/i;

const DESTRUCTIVE_ACTION_RE =
  /(?:^|[\s;|&`(])(rm\s+-[a-z]*[rf]|rm\s+\/|rmdir\b|unlink\b|shred\b|wipe\b|dd\s+if=|mkfs\b|fdisk\b|parted\b|truncate\b|wipefs\b)|\bfind\b[^;\n]*\s-delete\b|\bxargs\b[^;\n]*\brm\b|\bgit\s+(?:reset\s+--hard|clean\s+-[a-z]*f|push\s+(?:--force|-f))\b|\b(?:drop\s+(?:table|database|schema)|delete\s+from|truncate\s+table)\b|\b(?:recursive\s+delete|delete\s+in\s+root|purge\s+all|destroy|uninstall|format\s+\/|löschen|loeschen)\b|\b(?:hermes\s+update|systemctl\s+(?:stop|restart|disable)\s+hermes)\b/i;

const SENSITIVE_SYSTEM_PATH_RE =
  /(\.ssh\/|authorized_keys|\/etc\/passwd|\/etc\/shadow|\/etc\/sudoers|\bid_rsa\b|\bid_ed25519\b)/i;

function combineApprovalText(approval: HermesPendingApproval): string {
  return [
    approval.tool_name,
    approval.command,
    approval.description,
    approval.label,
    approval.path,
    approval.host,
    approval.risk,
    approval.reason,
  ]
    .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    .join(" ");
}

/**
 * Returns true if the approval touches a hard-protected red-zone action
 * (outgoing/mutating email, destructive deletion/system stop, or SSH/auth files)
 * that can NEVER be bypassed by auto-approve or user allow rules.
 */
export function isHardProtectedApproval(approval: HermesPendingApproval): boolean {
  const combined = combineApprovalText(approval);
  return (
    MAIL_WRITE_ACTION_RE.test(combined) ||
    DESTRUCTIVE_ACTION_RE.test(combined) ||
    SENSITIVE_SYSTEM_PATH_RE.test(combined)
  );
}

/**
 * Extracts a short, reusable match token (e.g. command binary or tool name)
 * for one-tap "always allow for this bot" rules on non-red-zone approvals.
 */
export function suggestApprovalRuleMatch(approval: HermesPendingApproval): string | null {
  if (isHardProtectedApproval(approval)) return null;
  const cmd = (approval.command || "").trim();
  if (cmd) {
    const firstPart = cmd.split(/[|;&\n]/)[0]?.trim() || "";
    const tokens = firstPart.split(/\s+/).filter(Boolean);
    const bin = tokens[0]?.replace(/^.*\//, "") || "";
    if (bin && /^[a-zA-Z0-9._-]{2,32}$/.test(bin)) {
      if (
        ["git", "docker", "npm", "npx", "python", "python3", "systemctl"].includes(bin.toLowerCase()) &&
        tokens[1] &&
        /^[a-zA-Z0-9._-]{2,24}$/.test(tokens[1])
      ) {
        return `${bin} ${tokens[1]}`;
      }
      return bin;
    }
  }
  const host = (approval.host || "").trim();
  if (host && host.length <= 48) return host;
  const tool = (approval.tool_name || "").trim();
  if (tool && tool.length <= 36) return tool;
  return null;
}

const RULES_STORAGE_KEY = "hermes-pocket.approvalRules";

/** A user rule: when the request text contains `match`, always allow it or always ask. */
export interface ApprovalRule {
  id: string;
  match: string;
  action: "allow" | "ask";
  /** Only for this bot (profile name); empty = every bot. */
  profile?: string;
}

export function loadApprovalRules(): ApprovalRule[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RULES_STORAGE_KEY) || "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is ApprovalRule =>
        !!r &&
        typeof r.id === "string" &&
        typeof r.match === "string" &&
        r.match.trim().length > 0 &&
        (r.action === "allow" || r.action === "ask")
    );
  } catch {
    return [];
  }
}

export function saveApprovalRules(rules: ApprovalRule[]): void {
  try {
    localStorage.setItem(RULES_STORAGE_KEY, JSON.stringify(rules.slice(0, 50)));
  } catch {
    // ignore storage errors
  }
}

export interface ApprovalPolicyDecision {
  action: "auto_once" | "ask";
  category?: "mail" | "destructive" | "sensitive" | "manual" | "rule";
  reason?: string;
}

/**
 * Evaluates whether an incoming Hermes approval request can be auto-approved
 * safely ("once") or MUST stop for explicit user confirmation.
 *
 * Always requires manual confirmation for:
 * - Any email / mail-related action
 * - Any destructive / deletion action (rm, unlink, drop, delete, force-reset, gateway stop)
 * - Sensitive credential / SSH / system auth paths
 */
export function evaluateApprovalPolicy(
  approval: HermesPendingApproval,
  autoApproveSafeEnabled: boolean,
  rules: ApprovalRule[] = [],
  profile?: string
): ApprovalPolicyDecision {
  const combined = combineApprovalText(approval);

  const applicable = rules.filter((r) => !r.profile || r.profile === profile);
  const hit = (action: ApprovalRule["action"]) =>
    applicable.find((r) => r.action === action && combined.toLowerCase().includes(r.match.trim().toLowerCase()));

  const askRule = hit("ask");
  if (askRule) {
    return { action: "ask", category: "rule", reason: `Deine Regel: immer fragen bei „${askRule.match}“` };
  }

  const protectedHit = isHardProtectedApproval(approval);
  // Allow rules never lift the built-in protection for outgoing mail, deletions and sensitive files.
  if (!protectedHit && hit("allow")) return { action: "auto_once" };

  if (!autoApproveSafeEnabled) {
    return { action: "ask", category: "manual", reason: "Manuelle Freigabe aktiv" };
  }

  if (MAIL_WRITE_ACTION_RE.test(combined)) {
    return {
      action: "ask",
      category: "mail",
      reason: "E-Mails senden, beantworten oder löschen erfordert immer deine Bestätigung",
    };
  }

  if (DESTRUCTIVE_ACTION_RE.test(combined)) {
    return {
      action: "ask",
      category: "destructive",
      reason: "Lösch- oder System-Aktion erfordert immer deine Bestätigung",
    };
  }

  if (SENSITIVE_SYSTEM_PATH_RE.test(combined)) {
    return {
      action: "ask",
      category: "sensitive",
      reason: "Zugriff auf sensible System-/SSH-Dateien erfordert deine Bestätigung",
    };
  }

  return { action: "auto_once" };
}
