/**
 * Shared TypeScript contracts aligned with Hermes Agent v0.23.4 REST + WebSocket JSON-RPC API.
 */

export interface HermesStatusResponse {
  version: string;
  release_date?: string;
  gateway_running: boolean;
  gateway_state?: string;
  auth_required: boolean;
  auth_providers: string[];
  auth_flows?: string[];
  overall?: string;
  components?: Record<string, { status: string; state?: string; [k: string]: unknown }>;
}

export interface HermesAuthUser {
  user_id: string;
  email: string;
  display_name: string;
  org_id: string;
  provider: string;
  expires_at: number;
}

export interface HermesProfile {
  name: string;
  path?: string;
  is_default: boolean;
  model: string | null;
  provider: string | null;
  has_env: boolean;
  skill_count: number;
  gateway_running: boolean;
  description: string;
  description_auto?: boolean;
  display_name: string;
  bot_title: string;
  ui_meta?: Record<string, unknown>;
  has_alias?: boolean;
}

export interface HermesSessionSummary {
  id: string;
  session_id?: string;
  title?: string | null;
  profile?: string | null;
  model?: string | null;
  source?: string | null;
  message_count?: number;
  started_at?: number | string | null;
  last_active?: number | string | null;
  ended_at?: number | string | null;
  preview?: string | null;
}

export interface HermesSessionSearchHit {
  id: string;
  session_id: string;
  profile: string;
  title?: string | null;
  snippet?: string | null;
  preview?: string | null;
  role?: string | null;
  source?: string | null;
  last_active?: number | string | null;
  session_started?: number | string | null;
  started_at?: number | string | null;
}

export interface HermesChatAttachmentPreview {
  name: string;
  isImage: boolean;
  previewUrl?: string;
}

/** One `message_agent` call: which teammates were asked what. */
export interface HermesHandoff {
  /** Handles as the bot wrote them, without "@" (e.g. "mia-einkauf", "hermes"). */
  targets: string[];
  message: string;
  /** The tool call id, when Hermes stored or streamed one. Only this links a result to the call. */
  callId?: string;
}

/** A delivery outcome (`{"outcome": …, "delivery_id": …}`) found in a stored row. IDs and status only. */
export interface HermesDeliveryOutcome {
  deliveryId: string;
  /** Hermes delivery status: settled, queued, claimed, pending, ambiguous, failed, cancelled. */
  status: string;
  /** True only for a settled delivery that carried a reply. The reply text itself is never kept. */
  replied: boolean;
  /** Why a delivery is still open (Hermes `target_state`, allowlisted values only). */
  targetState?: "waiting_approval" | "waiting_clarify" | "unreachable" | "paused" | "working";
}

/** A parsed `message_agent` tool result: a hand-off ack per target, never a reply. */
export interface HermesDeliveryAck {
  /** Per target (normalized handle, or "" when the ack names none). */
  entries: { to: string; deliveryId?: string; failed: boolean }[];
  /** The whole call failed (`{"error": …}` without per-target entries). */
  failed: boolean;
}

export interface HermesChatMessage {
  id?: string | number;
  row_id?: number;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  reasoning?: string | null;
  tool_name?: string | null;
  /** Tool rows: the assistant tool call this row answers. */
  tool_call_id?: string;
  /** Tool rows of `message_agent`: the parsed ack (ids only), so the cache can keep it without the raw text. */
  delivery_ack?: HermesDeliveryAck;
  timestamp?: number | string | null;
  display_kind?: string | null;
  /** `message_agent` calls made in this assistant turn (who was asked what). */
  handoffs?: HermesHandoff[];
  /** Delivery outcomes reported in this row (teammate wake-ups), matched by delivery id. */
  delivery_outcomes?: HermesDeliveryOutcome[];
  streaming?: boolean;
  error?: string | null;
  attachments?: HermesChatAttachmentPreview[];
  /** User rows: the ids of the sends this message came from. */
  submission_ids?: string[];
  /** User rows: the bot answered with a hidden `[SILENT]`, which is not kept as a row of its own. */
  answered_silently?: boolean;
  /** Only on this device: the chat a message was just sent to, until the stored version arrives. */
  sent_session?: string;
  /** Only on this device: when an answer finished here, until its stored version arrives. */
  settled_at?: number;
  /** Only on this device: keeps the bubble's identity on screen when its stored version arrives. */
  ui_key?: string;
}

export interface HermesRoomMember {
  member_id?: string | null;
  profile?: string | null;
  handle?: string | null;
  display_name?: string | null;
  target?: Record<string, unknown> | null;
}

export interface HermesRoomActor {
  kind: string;
  id: string;
  profile?: string | null;
  display_name?: string | null;
  connection_id?: string | null;
}

export interface HermesRoomEvent {
  room_id: string;
  seq: number;
  event_id: string;
  kind: string;
  actor: HermesRoomActor;
  authority_epoch?: number | null;
  payload: Record<string, unknown>;
  created_at: number;
  idempotent?: boolean;
}

export interface HermesRoom {
  room_id: string;
  name: string;
  members: HermesRoomMember[];
  authority_gateway_id: string;
  authority_epoch: number;
  revision: number;
  created_at: number;
  updated_at: number;
  disbanded_at?: number | null;
  latest_seq?: number | null;
}

export interface HermesRoomMemberActivity {
  member_id: string;
  profile?: string | null;
  status: "queued" | "running" | "stopping" | string;
  thread_id?: string | null;
  round_index?: number | null;
  started_at?: number | null;
  tool?: string | null;
  progress_at?: number | null;
}

export interface HermesRoomContext {
  purpose?: string;
  notes?: string;
  routing?: "everyone" | "lead" | "auto";
  lead_member_id?: string | null;
}

export interface HermesRoomDriverStatus {
  running?: boolean;
  working?: boolean;
  blocked?: boolean;
  member_activity?: HermesRoomMemberActivity[];
  last_error?: string | null;
}

export interface HermesRoomState {
  room: HermesRoom;
  latest_seq?: number;
  driver_status?: HermesRoomDriverStatus | null;
  activities?: HermesRoomMemberActivity[];
  active_members?: HermesRoomMemberActivity[];
  context?: HermesRoomContext | null;
  driver_running?: boolean;
  [k: string]: unknown;
}

export interface HermesGroupsCapabilities {
  protocol_version: number;
  driver: boolean;
  persistent_process: boolean;
  authority_gateway_id: string;
  features: string[];
  methods: string[];
  max_log_limit: number;
  seatable_profiles?: string[] | null;
}

export interface HermesCronJob {
  id: string;
  /** runs only its script, without the AI (Hermes `--no-agent`) */
  no_agent?: boolean | null;
  profile?: string | null;
  profile_name?: string | null;
  is_default_profile?: boolean;
  name?: string | null;
  prompt?: string | null;
  script?: string | null;
  skills?: string[] | null;
  schedule?: { kind?: string; expr?: string; run_at?: string; display?: string };
  schedule_display?: string | null;
  repeat?: { times: number | null; completed?: number } | null;
  enabled: boolean;
  state?: string | null;
  deliver?: string | null;
  model?: string | null;
  provider?: string | null;
  last_run_at?: string | null;
  next_run_at?: string | null;
  last_status?: string | null;
  last_error?: string | null;
  timezone?: string | null;
}

export interface HermesCronRun {
  id?: string;
  run_id?: string;
  job_id?: string;
  started_at?: string | number | null;
  finished_at?: string | number | null;
  completed_at?: string | number | null;
  status?: string | null;
  outcome?: string | null;
  error?: string | null;
  summary?: string | null;
  output?: string | null;
  duration_ms?: number | null;
}

export interface HermesMessagingEnvVar {
  key: string;
  required: boolean;
  is_set: boolean;
  description: string;
  prompt: string;
  help: string;
  url: string | null;
  is_password: boolean;
  is_list?: boolean;
  value?: string | null;
  advanced: boolean;
}

export interface HermesMessagingPlatform {
  id: string;
  name: string;
  description: string;
  docs_url?: string;
  enabled: boolean;
  configured: boolean;
  gateway_running: boolean;
  state: string;
  error_code: string | null;
  error_message: string | null;
  updated_at: string | null;
  home_channel: { platform: string; chat_id: string; name: string; thread_id?: string } | null;
  env_vars: HermesMessagingEnvVar[];
}

export interface HermesPendingApproval {
  id?: string;
  approval_id?: string;
  prompt_id?: string;
  request_id?: string;
  server_request_id?: string | number;
  kind?: "command" | "access" | "network" | "clarify" | "approval" | string;
  tool_name?: string;
  command?: string;
  description?: string;
  reason?: string;
  path?: string | null;
  access?: string | null;
  host?: string | null;
  label?: string | null;
  risk?: string | null;
  allow_permanent?: boolean | null;
  allow_session?: boolean | null;
  choices?: string[];
  execution_generation?: number;
  [k: string]: unknown;
}

export interface HermesClarifyQuestion {
  qid: string;
  question: string;
  choices?: string[] | null;
  multi_select?: boolean;
}

export interface HermesFallbackProvider {
  provider: string;
  model: string;
}

export interface HermesPlanGauge {
  id?: string;
  label?: string;
  used_bp?: number;
  resets_at_ms?: number | null;
}

export interface HermesUsageLimitSuggestion {
  model: string;
  label: string;
  note?: string;
  provider?: string;
}

export interface HermesUsageLimitError {
  gauge_id?: string;
  scope?: string;
  limit_name?: string;
  resets_at_ms?: number | null;
  message?: string;
  suggestions?: HermesUsageLimitSuggestion[];
  current_model?: string;
}

export interface HermesErrorSurface {
  layer?: string;
  code?: string;
  retryable?: boolean;
  provider?: string | null;
  model?: string | null;
  resets_at?: number | null;
  usage_limit?: HermesUsageLimitError | null;
}

export interface HermesAccountUsageResponse {
  lines?: string[];
  nous_lines?: string[];
  nous_route?: boolean;
  [k: string]: unknown;
}

export interface HermesConnectorRow {
  connector: string;
  enabled: boolean;
  connected: boolean;
  connection_status: "pending" | "active" | "failed" | "expired" | "revoked" | "inactive" | null;
  status_reason: string | null;
  gateway_disabled_tools?: string[];
}

export interface HermesConnectorCatalogRow {
  slug: string;
  name: string;
  description: string;
  category: string;
  logo_url?: string | null;
}

export interface HermesConnectorAccount {
  connection_id: string;
  connector: string;
  status: string;
  status_reason?: string | null;
  label: string;
  alias?: string | null;
  active: boolean;
  disabled?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface HermesConnectionTargetEnvField {
  name: string;
  required: boolean;
  secret: boolean;
  default?: string;
  prompt?: string | null;
}

export interface HermesConnectionTarget {
  name: string;
  kind?: string;
  action?: string;
  state: string;
  resolved?: boolean | null;
  detail?: string | null;
  instructions?: string | null;
  discovery_error?: string | null;
  connect_url?: string | null;
  connection_id?: string | null;
  alias?: string | null;
  display?: string | null;
  description?: string | null;
  required_env?: HermesConnectionTargetEnvField[] | null;
}

export interface HermesConnectionRequest {
  op_id: string;
  seq?: number;
  deadline_at?: number;
  targets: HermesConnectionTarget[];
  settled?: boolean;
}

export interface HermesServerRequest {
  id: string | number;
  method: string;
  params: Record<string, unknown>;
}

export interface HermesMcpServer {
  name: string;
  enabled?: boolean;
  transport?: string;
  url?: string | null;
  command?: string | null;
  connected?: boolean;
  status?: string | null;
  tool_count?: number | null;
  error?: string | null;
  auth_type?: string | null;
  oauth_supported?: boolean;
  source?: string | null;
  [k: string]: unknown;
}

export interface HermesMcpCatalogEntry {
  name: string;
  display_name?: string;
  title?: string;
  description?: string;
  category?: string;
  installed?: boolean;
  enabled?: boolean;
  auth_type?: string;
  [k: string]: unknown;
}

export interface HermesModelOptionProvider {
  slug: string;
  name: string;
  models: string[];
  featured_models?: string[] | null;
  total_models?: number | null;
  is_current?: boolean | null;
  authenticated?: boolean | null;
  warning?: string | null;
  unavailable_models?: string[] | null;
}

export interface HermesModelOptionsResponse {
  providers: HermesModelOptionProvider[];
  model: string;
  provider: string;
}

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse<T = unknown> {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: T;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface JsonRpcEventFrame {
  jsonrpc: "2.0";
  method: "event";
  params: {
    type: string;
    payload?: Record<string, unknown>;
    session_id?: string;
    seq?: number;
    replay_epoch?: string;
    execution_generation?: number;
    admission_id?: string;
  };
}
