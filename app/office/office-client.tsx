"use client";

import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Bell,
  Building2,
  CheckCircle2,
  Clock3,
  ChevronLeft,
  Download,
  Globe,
  Mail,
  MapPin,
  Moon,
  Phone,
  Plus,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  LayoutDashboard,
  ClipboardList,
  MessageSquare,
  UsersRound,
  WifiOff,
  XCircle,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { useTheme } from "next-themes";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
} from "react";
import styles from "./office.module.css";
import { countLeadsByCategory, distributeLeadScores, summarizeWorkspace } from "@/lib/data";

type TaskType = "discover" | "emails" | "score" | "pitch" | "send";
type TaskStatus =
  | "queued"
  | "assigned"
  | "running"
  | "completed"
  | "failed"
  | "timed_out"
  | "interrupted";
type ConnectionState = "connecting" | "connected" | "reconnecting";

type OfficeTask = {
  id: string;
  task: TaskType;
  role: string;
  status: TaskStatus;
  lead_name: string | null;
  created_at: string;
  assigned_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  exit_code: number | null;
  error: string | null;
  input?: Record<string, unknown>;
  result?: Record<string, unknown> | null;
};

type OfficeEvent = {
  id: number;
  task_id: string;
  type: string;
  message: string;
  data: Record<string, unknown>;
  created_at: string;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  taskId?: string;
  responseForTaskId?: string;
};

type EmployeeChats = Record<string, ChatMessage[] | undefined>;

type PageId = "overview" | "leads" | "prospects" | "inbox" | "workflows" | "analytics" | "settings";

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "Dashboard", icon: LayoutDashboard },
  { id: "leads", label: "Leads", icon: Building2 },
  { id: "prospects", label: "Clients", icon: UsersRound },
  { id: "workflows", label: "Run Work", icon: ClipboardList },
  { id: "inbox", label: "Team Chat", icon: MessageSquare },
  { id: "analytics", label: "Reports", icon: Activity },
  { id: "settings", label: "Settings", icon: Settings },
];

type PendingChatTask = {
  staffId: StaffId;
  task: TaskType;
  city?: string;
  area?: string;
  category?: string;
  leadName?: string;
  messageId: string;
};

type ProspectStatus = "new" | "contacted" | "replied" | "opted-out" | "client";

type Prospect = {
  id: number;
  name: string;
  category: string;
  city: string;
  phone: string;
  email: string;
  website: string;
  hasWebsite: boolean | null;
  score: number;
  status: ProspectStatus;
  reviews: number;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
};

type ProspectActivity = {
  id: number;
  prospectId: number;
  eventType: string;
  fromStatus: ProspectStatus | null;
  toStatus: ProspectStatus | null;
  createdAt: string;
};

type PitchDraft = {
  id: number | null;
  lead_name: string;
  email: string;
  subject: string;
  body: string;
  source_task_id: string | null;
  created_at: string | null;
  updated_at: string | null;
  saved: boolean;
};

type LeadStatus = "new" | "ready" | "contacted" | "opted-out";

type Lead = {
  name: string;
  category: string;
  city: string;
  location: string;
  email: string;
  all_emails: string[];
  email_status: "verified_source" | "format_only" | "not_found";
  email_source: string;
  email_source_url: string;
  phone: string;
  phone_status: "verified_source" | "not_found";
  phone_source: string;
  phone_source_url: string;
  website: string;
  website_status: string;
  website_issues: string[];
  issue: string;
  service_opportunity: string;
  priority_score: number;
  address: string;
  source: string;
  source_url: string;
  date: string;
  score: number | null;
  status: LeadStatus;
  sent_at: string;
};

type Employee = {
  task: TaskType;
  name: string;
  role: string;
};

const EMPLOYEES: Employee[] = [
  { task: "discover", name: "Ali", role: "Discover Agent" },
  { task: "emails", name: "Ayesha", role: "Email Hunter Agent" },
  { task: "score", name: "Hassan", role: "Scoring Agent" },
  { task: "pitch", name: "Sara", role: "Pitch Writer Agent" },
  { task: "send", name: "Zainab", role: "Sender Agent" },
];

const CHAT_STORAGE_KEY = "ai-khan-employee-chats-v1";
const CHAT_LIMIT_PER_EMPLOYEE = 200;
const CATEGORY_COMMANDS: Array<{ category: string; patterns: RegExp[] }> = [
  { category: "restaurant", patterns: [/\brestaurants?\b/i] },
  { category: "cafe", patterns: [/\bcafes?\b/i, /\bcoffee shops?\b/i] },
  { category: "fast_food", patterns: [/\bfast[\s-]?food\b/i] },
  { category: "hotel", patterns: [/\bhotels?\b/i] },
  { category: "clinic", patterns: [/\bclinics?\b/i, /\bdoctors?\b/i, /\bdentists?\b/i] },
  { category: "pharmacy", patterns: [/\bpharmacies\b/i, /\bpharmacy\b/i] },
  { category: "hospital", patterns: [/\bhospitals?\b/i] },
  { category: "school", patterns: [/\bschools?\b/i] },
  { category: "college", patterns: [/\bcolleges?\b/i, /\buniversities\b/i] },
  { category: "gym", patterns: [/\bgyms?\b/i, /\bfitness centres?\b/i, /\bfitness centers?\b/i] },
  { category: "beauty_salon", patterns: [/\bbeauty salons?\b/i, /\bsalons?\b/i] },
  { category: "hairdresser", patterns: [/\bhairdressers?\b/i, /\bbarbers?\b/i] },
  { category: "supermarket", patterns: [/\bsupermarkets?\b/i] },
  { category: "shop", patterns: [/\bshops?\b/i] },
  { category: "bakery", patterns: [/\bbakeries\b/i, /\bbakery\b/i] },
  { category: "estate_agent", patterns: [/\breal estate\b/i, /\bestate agents?\b/i] },
  { category: "car_repair", patterns: [/\bcar repairs?\b/i, /\bmechanics?\b/i] },
  { category: "lawyer", patterns: [/\blawyers?\b/i, /\battorneys?\b/i] },
  { category: "office", patterns: [/\boffices?\b/i] },
  { category: "bank", patterns: [/\bbanks?\b/i] },
  { category: "travel_agency", patterns: [/\btravel agencies\b/i, /\btravel agency\b/i] },
];
const LAHORE_AREAS = [
  "Gulberg", "DHA", "Johar Town", "Model Town", "Wapda Town",
  "Bahria Town", "Iqbal Town", "Township", "Cantt",
];

type StaffId = "azhar" | "khan" | "ali" | "ayesha" | "hassan" | "sara" | "zainab";
type HairStyle = "side-part" | "curls" | "long" | "short" | "bun" | "hijab" | "fade" | "waves";

type OfficeStaff = {
  id: StaffId;
  name: string;
  title: string;
  task: TaskType | null;
  responsibilities: string;
  skin: string;
  hair: string;
  outfit: string;
  accent: string;
  hairStyle: HairStyle;
  facialHair?: boolean;
};

type FloorMode = "desks" | "lounge";
type FloorCue = {
  kind: "recall" | "success";
  message: string;
  taskId: string;
  staffId?: StaffId;
  sequence: number;
};
type StaffStation = { x: number; y: number; width: number; leadership?: boolean };

const OFFICE_STAFF: OfficeStaff[] = [
  {
    id: "azhar",
    name: "Azhar",
    title: "Boss · Founder",
    task: null,
    responsibilities: "Sets business priorities and reviews the Command Center’s overall work.",
    skin: "#bd8060",
    hair: "#34251f",
    outfit: "#243d59",
    accent: "#d8b27d",
    hairStyle: "side-part",
    facialHair: true,
  },
  {
    id: "khan",
    name: "Khan",
    title: "Senior AI Operations Manager",
    task: null,
    responsibilities: "Coordinates approved work, monitors real execution status, and reports task results to Azhar.",
    skin: "#a96f51",
    hair: "#241d1c",
    outfit: "#355f59",
    accent: "#8be2bd",
    hairStyle: "curls",
  },
  {
    id: "ali",
    name: "Ali",
    title: "Discover Agent",
    task: "discover",
    responsibilities: "Runs approved lead discovery and brings verified results back to the team.",
    skin: "#c58a68",
    hair: "#30241f",
    outfit: "#52775f",
    accent: "#b5d3a7",
    hairStyle: "short",
  },
  {
    id: "ayesha",
    name: "Ayesha",
    title: "Email Hunter Agent",
    task: "emails",
    responsibilities: "Finds publicly listed business contact emails and records their source.",
    skin: "#e1b18f",
    hair: "#3d2925",
    outfit: "#bd756b",
    accent: "#f0c4ae",
    hairStyle: "long",
  },
  {
    id: "hassan",
    name: "Hassan",
    title: "Scoring Agent",
    task: "score",
    responsibilities: "Scores leads using the existing transparent scoring criteria.",
    skin: "#9b684d",
    hair: "#242323",
    outfit: "#647995",
    accent: "#c5d1e0",
    hairStyle: "fade",
    facialHair: true,
  },
  {
    id: "sara",
    name: "Sara",
    title: "Pitch Writer Agent",
    task: "pitch",
    responsibilities: "Creates personalized pitch drafts that can be reviewed and edited before use.",
    skin: "#d29a78",
    hair: "#5b352d",
    outfit: "#76648f",
    accent: "#d3b9eb",
    hairStyle: "waves",
  },
  {
    id: "zainab",
    name: "Zainab",
    title: "Sender Agent · Dry-run only",
    task: "send",
    responsibilities: "Previews the sender workflow in dry-run mode only; this workstation never sends live email.",
    skin: "#a66f52",
    hair: "#342825",
    outfit: "#547d78",
    accent: "#aee0d6",
    hairStyle: "hijab",
  },
];

const STAFF_STATIONS: Record<StaffId, StaffStation> = {
  azhar: { x: 470, y: 70, width: 560, leadership: true },
  khan: { x: 42, y: 800, width: 390, leadership: true },
  ali: { x: 1110, y: 200, width: 440 },
  ayesha: { x: 1110, y: 470, width: 440 },
  hassan: { x: 1110, y: 740, width: 440 },
  sara: { x: 42, y: 210, width: 390 },
  zainab: { x: 470, y: 800, width: 390 },
};

const LOUNGE_POSITIONS: Partial<Record<StaffId, { x: number; y: number }>> = {
  ali: { x: 570, y: 450 },
  ayesha: { x: 760, y: 450 },
  hassan: { x: 950, y: 450 },
  sara: { x: 570, y: 650 },
  zainab: { x: 950, y: 650 },
};

const TASK_LABELS: Record<TaskType, string> = {
  discover: "Discover leads",
  emails: "Find contact emails",
  score: "Score leads",
  pitch: "Write a pitch",
  send: "Review sender dry-run",
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  queued: "Queued",
  assigned: "Assigned",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  timed_out: "Timed out",
  interrupted: "Interrupted",
};

const STATUS_CLASSES: Record<TaskStatus, string> = {
  queued: styles.statusQueued,
  assigned: styles.statusAssigned,
  running: styles.statusRunning,
  completed: styles.statusCompleted,
  failed: styles.statusFailed,
  timed_out: styles.statusTimedOut,
  interrupted: styles.statusInterrupted,
};

const TERMINAL_STATUSES = new Set<TaskStatus>([
  "completed",
  "failed",
  "timed_out",
  "interrupted",
]);

const PROSPECT_STATUS_LABELS: Record<ProspectStatus, string> = {
  new: "New",
  contacted: "Contacted",
  replied: "Replied",
  "opted-out": "Opted out",
  client: "Client",
};

const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  ready: "Ready",
  contacted: "Contacted",
  "opted-out": "Opted out",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isProspectStatus(value: unknown): value is ProspectStatus {
  return value === "new" || value === "contacted" || value === "replied" ||
    value === "opted-out" || value === "client";
}

function isLeadStatus(value: unknown): value is LeadStatus {
  return value === "new" || value === "ready" || value === "contacted" ||
    value === "opted-out";
}

function isProspect(value: unknown): value is Prospect {
  return isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    typeof value.category === "string" &&
    typeof value.city === "string" &&
    typeof value.phone === "string" &&
    typeof value.email === "string" &&
    typeof value.website === "string" &&
    (value.hasWebsite === null || typeof value.hasWebsite === "boolean") &&
    typeof value.score === "number" &&
    isProspectStatus(value.status) &&
    typeof value.reviews === "number" &&
    typeof value.isDemo === "boolean" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string";
}

function isLead(value: unknown): value is Lead {
  return isRecord(value) &&
    typeof value.name === "string" &&
    typeof value.category === "string" &&
    typeof value.city === "string" &&
    typeof value.location === "string" &&
    typeof value.email === "string" &&
    Array.isArray(value.all_emails) &&
    value.all_emails.every((email) => typeof email === "string") &&
    (value.email_status === "verified_source" || value.email_status === "format_only" || value.email_status === "not_found") &&
    typeof value.email_source === "string" &&
    typeof value.email_source_url === "string" &&
    typeof value.phone === "string" &&
    (value.phone_status === "verified_source" || value.phone_status === "not_found") &&
    typeof value.phone_source === "string" &&
    typeof value.phone_source_url === "string" &&
    typeof value.website === "string" &&
    typeof value.website_status === "string" &&
    Array.isArray(value.website_issues) &&
    value.website_issues.every((issue) => typeof issue === "string") &&
    typeof value.issue === "string" &&
    typeof value.service_opportunity === "string" &&
    typeof value.priority_score === "number" &&
    typeof value.address === "string" &&
    typeof value.source === "string" &&
    typeof value.source_url === "string" &&
    typeof value.date === "string" &&
    (value.score === null || typeof value.score === "number") &&
    isLeadStatus(value.status) &&
    typeof value.sent_at === "string";
}

function parseProspectList(payload: unknown): Prospect[] {
  if (!Array.isArray(payload) || !payload.every(isProspect)) {
    throw new Error("The prospects API returned an invalid record list.");
  }
  return payload;
}

function isProspectActivity(value: unknown): value is ProspectActivity {
  return isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.prospectId === "number" &&
    typeof value.eventType === "string" &&
    (value.fromStatus === null || isProspectStatus(value.fromStatus)) &&
    (value.toStatus === null || isProspectStatus(value.toStatus)) &&
    typeof value.createdAt === "string";
}

function parseProspectActivity(payload: unknown): ProspectActivity[] {
  if (!isRecord(payload) || !Array.isArray(payload.activities) ||
      !payload.activities.every(isProspectActivity)) {
    throw new Error("The prospects API returned invalid activity history.");
  }
  return payload.activities;
}

function isPitchDraft(value: unknown): value is PitchDraft {
  return isRecord(value) &&
    (value.id === null || typeof value.id === "number") &&
    typeof value.lead_name === "string" &&
    typeof value.email === "string" &&
    typeof value.subject === "string" &&
    typeof value.body === "string" &&
    (value.source_task_id === null || typeof value.source_task_id === "string") &&
    (value.created_at === null || typeof value.created_at === "string") &&
    (value.updated_at === null || typeof value.updated_at === "string") &&
    typeof value.saved === "boolean";
}

function parsePitchDraft(payload: unknown): PitchDraft | null {
  if (!isRecord(payload) || !(payload.draft === null || isPitchDraft(payload.draft))) {
    throw new Error("The office API returned an invalid pitch draft.");
  }
  return payload.draft;
}

function parseLeadList(payload: unknown): Lead[] {
  if (!isRecord(payload) || !Array.isArray(payload.leads) || !payload.leads.every(isLead)) {
    throw new Error("The leads API returned an invalid record list.");
  }
  return payload.leads;
}

function isTaskType(value: unknown): value is TaskType {
  return value === "discover" || value === "emails" || value === "score" ||
    value === "pitch" || value === "send";
}

function isTaskStatus(value: unknown): value is TaskStatus {
  return value === "queued" || value === "assigned" || value === "running" ||
    value === "completed" || value === "failed" || value === "timed_out" ||
    value === "interrupted";
}

function isOfficeTask(value: unknown): value is OfficeTask {
  return isRecord(value) &&
    typeof value.id === "string" &&
    isTaskType(value.task) &&
    typeof value.role === "string" &&
    isTaskStatus(value.status) &&
    (value.lead_name === null || typeof value.lead_name === "string") &&
    typeof value.created_at === "string" &&
    (value.assigned_at === null || typeof value.assigned_at === "string") &&
    (value.started_at === null || typeof value.started_at === "string") &&
    (value.completed_at === null || typeof value.completed_at === "string") &&
    (value.exit_code === null || typeof value.exit_code === "number") &&
    (value.error === null || typeof value.error === "string") &&
    (value.result === undefined || value.result === null || isRecord(value.result));
}

function isOfficeEvent(value: unknown): value is OfficeEvent {
  return isRecord(value) &&
    typeof value.id === "number" &&
    typeof value.task_id === "string" &&
    typeof value.type === "string" &&
    typeof value.message === "string" &&
    isRecord(value.data) &&
    typeof value.created_at === "string";
}

function parseTaskList(payload: unknown): OfficeTask[] {
  if (!isRecord(payload) || !Array.isArray(payload.tasks)) {
    throw new Error("The office API returned invalid task history.");
  }
  const taskValues: unknown[] = payload.tasks;
  if (!taskValues.every(isOfficeTask)) {
    throw new Error("The office API returned an invalid task record.");
  }
  return taskValues;
}

function parseEventList(payload: unknown): OfficeEvent[] {
  if (!isRecord(payload) || !Array.isArray(payload.events)) {
    throw new Error("The office API returned invalid task events.");
  }
  const eventValues: unknown[] = payload.events;
  if (!eventValues.every(isOfficeEvent)) {
    throw new Error("The office API returned an invalid task event.");
  }
  return eventValues;
}

function parseTaskDetails(payload: unknown): OfficeTask {
  if (!isRecord(payload) || !isOfficeTask(payload.task)) {
    throw new Error("The office API returned invalid task details.");
  }
  return payload.task;
}

function classifyChatCommand(message: string): TaskType | null {
  if (/\b(send|bhej|dry[\s-]?run|outreach)\b/i.test(message)) return "send";
  if (/\b(pitch|proposal|draft|likh|write)\b/i.test(message)) return "pitch";
  if (/\b(score|scor|rank|rate|evaluate)\b/i.test(message)) return "score";
  if (/\b(emails?|e-mails?|email addresses?|contact details?)\b/i.test(message)) {
    return "emails";
  }
  if (
    /\b(find|discover|search|dhoond|dhond|talash|nikaal|leads?)\b/i.test(message) ||
    CATEGORY_COMMANDS.some(({ patterns }) => patterns.some((pattern) => pattern.test(message)))
  ) {
    return "discover";
  }
  return null;
}

function parseDiscoveryCommand(message: string): { city?: string; area?: string; category?: string } {
  const category = CATEGORY_COMMANDS.find(({ patterns }) =>
    patterns.some((pattern) => pattern.test(message)),
  )?.category;
  const romanUrduCity = message.match(
    /^\s*([A-Za-z][A-Za-z .'-]{0,50}?)\s+(?:ke|ki|ka)\s+/i,
  )?.[1];
  const englishCity = message.match(
    /\b(?:in|from)\s+([A-Za-z][A-Za-z .'-]{0,50}?)(?=\s+(?:find|search|please|dhoond|dhond|karo|kar do)\b|$)/i,
  )?.[1];
  const city = (romanUrduCity ?? englishCity)?.trim();
  const area = LAHORE_AREAS.find((candidate) =>
    new RegExp(`\\b${candidate}\\b`, "i").test(message),
  ) ?? message.match(/\b(?:area|town|sector)\s+([A-Za-z][A-Za-z .'-]{0,40})/i)?.[1]?.trim();
  return {
    ...(city ? { city } : {}),
    ...(area ? { area } : {}),
    ...(category ? { category } : {}),
  };
}

function isChatMessage(value: unknown): value is ChatMessage {
  return isRecord(value) &&
    typeof value.id === "string" &&
    (value.role === "user" || value.role === "assistant") &&
    typeof value.content === "string" &&
    typeof value.createdAt === "string" &&
    (value.taskId === undefined || typeof value.taskId === "string") &&
    (value.responseForTaskId === undefined || typeof value.responseForTaskId === "string");
}

function parseEmployeeChats(value: unknown): EmployeeChats {
  if (!isRecord(value)) throw new Error("Saved employee chat history is invalid.");
  const chats: EmployeeChats = {};
  for (const [staffId, messages] of Object.entries(value)) {
    if (!Array.isArray(messages)) {
      throw new Error("Saved employee chat history is invalid.");
    }
    if (!messages.every(isChatMessage)) {
      throw new Error("Saved employee chat contains an invalid message.");
    }
    chats[staffId] = messages.slice(-CHAT_LIMIT_PER_EMPLOYEE);
  }
  return chats;
}

function taskResponseMessage(task: OfficeTask): string {
  if (task.status !== "completed") {
    return `${STATUS_LABELS[task.status]}: ${task.error || "The task did not complete successfully."}`;
  }
  const result = task.result;
  if (!result) return "Task completed; the backend returned no structured result.";
  if (task.task === "pitch") {
    const subject = typeof result.subject === "string" ? result.subject : "";
    const body = typeof result.body === "string" ? result.body : "";
    return subject && body
      ? `Pitch draft completed.\n\nSubject: ${subject}\n\n${body}`
      : "Pitch task completed, but the backend result did not contain both a subject and body.";
  }
  if (task.task === "send") {
    return result.dry_run === true
      ? "Dry-run completed. No emails were sent."
      : "The task completed, but the backend result did not confirm dry-run mode.";
  }
  const details = Object.entries(result)
    .map(([key, value]) => `${key.replaceAll("_", " ")}: ${
      typeof value === "string" ? value : JSON.stringify(value)
    }`)
    .join("\n");
  return details ? `Task completed.\n${details}` : "Task completed with an empty result.";
}

async function requestJson(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, { ...init, cache: "no-store" });
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`The office API returned an unreadable response (${response.status}).`);
  }
  if (!response.ok) {
    const message = isRecord(payload) && typeof payload.error === "string"
      ? payload.error
      : `Office request failed (${response.status}).`;
    throw new Error(message);
  }
  return payload;
}

function mergeEvents(current: OfficeEvent[], incoming: OfficeEvent[]): OfficeEvent[] {
  const eventsById = new Map<number, OfficeEvent>();
  for (const event of [...current, ...incoming]) eventsById.set(event.id, event);
  return Array.from(eventsById.values()).sort((a, b) => b.id - a.id).slice(0, 40);
}

function formatTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
}

function downloadRecords(
  filename: string,
  content: string,
  type: "text/csv;charset=utf-8" | "application/json;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  const safe = /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

function displayTaskName(task: TaskType): string {
  return EMPLOYEES.find((employee) => employee.task === task)?.name ?? task;
}

function prospectActivityLabel(activity: ProspectActivity): string {
  if (activity.eventType === "created") return "Prospect created";
  if (activity.eventType !== "status_changed") return "Activity recorded";
  const previous = activity.fromStatus
    ? PROSPECT_STATUS_LABELS[activity.fromStatus]
    : "Unknown";
  const next = activity.toStatus
    ? PROSPECT_STATUS_LABELS[activity.toStatus]
    : "Unknown";
  return `Status changed: ${previous} → ${next}`;
}

function stateIcon(status: TaskStatus) {
  if (status === "completed") return <CheckCircle2 aria-hidden="true" />;
  if (status === "failed" || status === "timed_out" || status === "interrupted") {
    return <XCircle aria-hidden="true" />;
  }
  if (status === "queued" || status === "assigned") return <Clock3 aria-hidden="true" />;
  return <Activity aria-hidden="true" />;
}

function latestTaskFor(tasks: OfficeTask[], taskType: TaskType): OfficeTask | null {
  return tasks
    .filter((task) => task.task === taskType)
    .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))[0] ?? null;
}

function CharacterIllustration({
  staff,
  pose = "desk",
  expression = "neutral",
  walkDirection,
}: {
  staff: OfficeStaff;
  pose?: "desk" | "lounge" | "success";
  expression?: "neutral" | "angry";
  walkDirection?: "to-lounge" | "to-desk";
}) {
  let backHair;
  let frontHair;

  switch (staff.hairStyle) {
    case "curls":
      backHair = (
        <g fill={staff.hair}>
          <circle cx="40" cy="31" r="12" /><circle cx="49" cy="17" r="12" />
          <circle cx="62" cy="14" r="13" /><circle cx="75" cy="19" r="12" />
          <circle cx="82" cy="32" r="11" /><circle cx="39" cy="45" r="9" />
        </g>
      );
      frontHair = <path d="M37 35Q42 18 59 19Q76 18 81 36L75 31Q68 35 62 28Q54 37 44 31Z" fill={staff.hair} />;
      break;
    case "long":
      backHair = <path d="M37 34Q38 15 59 15Q82 16 82 40L80 96Q70 108 64 92L62 67L51 95Q37 103 34 88L37 53Z" fill={staff.hair} />;
      frontHair = <path d="M37 35Q38 15 59 15Q80 16 82 35Q72 31 68 25Q59 35 45 32Z" fill={staff.hair} />;
      break;
    case "bun":
      backHair = <g fill={staff.hair}><circle cx="76" cy="18" r="13" /><path d="M37 35Q38 15 59 15Q81 16 81 39L78 62L69 51L43 54L37 42Z" /></g>;
      frontHair = <path d="M38 34Q39 16 59 16Q76 16 80 34L70 30Q59 35 46 29Z" fill={staff.hair} />;
      break;
    case "hijab":
      backHair = <path d="M32 43Q32 11 60 11Q88 12 88 44L83 79Q78 96 60 99Q42 96 37 80Z" fill={staff.outfit} />;
      frontHair = <path d="M41 39Q42 19 60 18Q78 19 79 39L73 33Q60 39 47 33Z" fill={staff.outfit} />;
      break;
    case "fade":
      backHair = <path d="M38 37Q39 17 59 17Q80 17 81 38L76 49L72 33Q59 37 46 32L42 49Z" fill={staff.hair} />;
      frontHair = <path d="M42 32Q49 18 61 19Q72 19 78 31Q66 29 59 27Q52 32 42 32Z" fill={staff.hair} />;
      break;
    case "waves":
      backHair = <path d="M36 38Q35 15 58 14Q82 15 83 39L81 72L74 79L70 50L43 50L40 78L34 69Z" fill={staff.hair} />;
      frontHair = <path d="M37 35Q39 14 59 15Q78 16 81 35Q73 30 68 26Q62 34 55 27Q47 35 37 35Z" fill={staff.hair} />;
      break;
    case "short":
      backHair = <path d="M38 39Q39 17 59 17Q80 17 81 39L76 49L72 34L45 35L42 49Z" fill={staff.hair} />;
      frontHair = <path d="M39 34Q43 17 60 17Q75 17 80 34L69 30L61 25L54 31L44 29Z" fill={staff.hair} />;
      break;
    case "side-part":
      backHair = <path d="M37 39Q37 16 59 16Q82 16 82 40L77 50L73 34L43 36L41 49Z" fill={staff.hair} />;
      frontHair = <path d="M38 35Q41 16 60 16Q76 16 81 33Q72 30 66 25Q58 33 47 31Z" fill={staff.hair} />;
      break;
  }

  return (
    <g className={
      walkDirection === "to-lounge"
        ? styles.walkingToLounge
        : walkDirection === "to-desk"
          ? styles.walkingToDesk
          : undefined
    }>
      {backHair}
      <path d="M45 62L45 77Q60 86 75 77L75 61Z" fill={staff.skin} />
      <path d="M30 79Q38 71 47 70L60 79L73 70Q83 72 91 80L99 126L21 126Z" fill={staff.outfit} />
      <path d="M47 72L60 84L73 72L68 93L60 88L52 93Z" fill={staff.accent} />
      {pose === "success" ? (
        <>
          <path d="M35 83Q27 71 21 59L29 54Q40 67 48 78L43 89Z" fill={staff.outfit} />
          <path d="M85 83Q93 71 99 59L91 54Q80 67 72 78L77 89Z" fill={staff.outfit} />
          <path d="M20 61Q17 55 21 52Q26 51 30 55L34 60L28 65Z" fill={staff.skin} />
          <path d="M100 61Q103 55 99 52Q94 51 90 55L86 60L92 65Z" fill={staff.skin} />
        </>
      ) : (
        <>
          <path d={pose === "lounge" ? "M34 82Q27 91 30 108L44 111L51 98L45 82Z" : "M34 82Q25 88 24 105L43 108L49 98L45 82Z"} fill={staff.outfit} />
          <path d={pose === "lounge" ? "M86 82Q93 91 90 108L76 111L69 98L75 82Z" : "M86 82Q95 89 96 105L77 108L71 98L75 82Z"} fill={staff.outfit} />
          <path d={pose === "lounge" ? "M30 106Q37 103 45 108L47 114Q39 118 30 113Z" : "M27 104Q36 101 47 105L49 112Q38 116 25 111Z"} fill={staff.skin} />
          <path d={pose === "lounge" ? "M90 106Q83 103 75 108L73 114Q81 118 90 113Z" : "M93 104Q83 101 73 105L71 112Q82 116 95 111Z"} fill={staff.skin} />
        </>
      )}
      <path d="M42 120L53 125L51 149L43 149ZM67 125L78 120L77 149L69 149Z" fill="#394c51" />
      <path d="M41 146Q47 144 53 148L54 153L40 153ZM67 148Q73 144 79 146L80 153L66 153Z" fill="#f1eee8" />
      <ellipse cx="60" cy="39" rx="22" ry="26" fill={staff.skin} />
      <ellipse cx="37" cy="42" rx="4" ry="6" fill={staff.skin} />
      <ellipse cx="83" cy="42" rx="4" ry="6" fill={staff.skin} />
      {frontHair}
      <path
        d={expression === "angry" ? "M49 40L56 42M64 42L72 40" : "M49 40Q53 38 56 40M64 40Q68 38 72 40"}
        fill="none"
        stroke={staff.hair}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <ellipse cx="53" cy="44" rx="1.7" ry="2.1" fill="#26333a" />
      <ellipse cx="68" cy="44" rx="1.7" ry="2.1" fill="#26333a" />
      <path d="M60 45L58 53L62 54" fill="none" stroke="#99674f" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      {staff.facialHair && (
        <path d="M50 56Q55 59 59 56Q64 59 70 55Q68 65 60 65Q52 64 50 56Z" fill={staff.hair} opacity=".92" />
      )}
      <path
        d={expression === "angry" ? "M54 62Q60 57 66 62" : pose === "success" ? "M53 59Q60 68 67 59" : "M55 60Q60 63 65 60"}
        fill="none"
        stroke="#874e43"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </g>
  );
}

function LegacyOfficeFloor({
  tasks,
  selectedStaffId,
  onSelectStaff,
  onHoverStaff,
  connection,
  floorMode,
  floorCue,
}: {
  tasks: OfficeTask[];
  selectedStaffId: StaffId;
  onSelectStaff: (id: StaffId) => void;
  onHoverStaff: (id: StaffId | null) => void;
  connection: ConnectionState;
  floorMode: FloorMode;
  floorCue: FloorCue | null;
}) {
  const recentTasks = [...tasks].sort(
    (left, right) => Date.parse(right.created_at) - Date.parse(left.created_at),
  );
  const activeTask = recentTasks.find((task) => !TERMINAL_STATUSES.has(task.status)) ?? null;

  function drawStation(staff: OfficeStaff, x: number, y: number, width: number, leadership = false) {
    const assignedTask = staff.task ? latestTaskFor(recentTasks, staff.task) : null;
    const employeeTask = assignedTask && !TERMINAL_STATUSES.has(assignedTask.status)
      ? assignedTask
      : null;
    const statusTask = staff.id === "azhar" || staff.id === "khan" ? activeTask : employeeTask;
    const errorCue = floorCue?.kind === "recall" && staff.id === "khan";
    const assignedTaskError = assignedTask &&
      (assignedTask.status === "failed" ||
        assignedTask.status === "timed_out" ||
        assignedTask.status === "interrupted");
    const unavailable = connection !== "connected";
    const status = unavailable
      ? "Status unavailable · backend offline"
      : staff.id === "azhar"
        ? activeTask ? `Team task · ${STATUS_LABELS[activeTask.status]}` : "Idle · no active task"
        : staff.id === "khan"
          ? errorCue
            ? "Alert · team recalled"
            : activeTask ? `Coordinating · ${STATUS_LABELS[activeTask.status]}` : "Idle · awaiting command"
          : employeeTask
            ? `${STATUS_LABELS[employeeTask.status]} · ${TASK_LABELS[employeeTask.task]}`
            : assignedTaskError
              ? floorMode === "lounge"
                ? `Idle · last run ${STATUS_LABELS[assignedTask.status].toLowerCase()}`
                : `Alert · ${STATUS_LABELS[assignedTask.status]}`
              : floorMode === "lounge"
                ? "Idle · in lounge"
                : "Idle · no assigned task";
    const taskName = staff.id === "azhar"
      ? "Office oversight"
      : staff.id === "khan"
        ? activeTask ? TASK_LABELS[activeTask.task] : "No active task"
        : employeeTask ? TASK_LABELS[employeeTask.task] : assignedTask ? TASK_LABELS[assignedTask.task] : "No task assigned";
    const center = width / 2;
    const personY = leadership ? 52 : 0;
    const deskY = leadership ? 174 : 110;
    const labelY = leadership ? 270 : 205;
    const deskWidth = leadership ? 272 : 246;
    const statusColor = unavailable
      ? "#687b76"
      : errorCue || (assignedTaskError && floorMode !== "lounge")
        ? "#a83b45"
        : statusTask
      ? {
          queued: "#8a5a16",
          assigned: "#326179",
          running: "#147451",
          completed: "#147451",
          failed: "#a83b45",
          timed_out: "#a83b45",
          interrupted: "#8a5a16",
        }[statusTask.status]
      : "#687b76";
    const loungePosition = LOUNGE_POSITIONS[staff.id];
    const inLounge = floorMode === "lounge" && !leadership && loungePosition;
    const characterX = inLounge
      ? loungePosition.x - (x + center - 60)
      : 0;
    const characterY = inLounge
      ? loungePosition.y - (y + personY)
      : 0;
    const successPose = floorCue?.kind === "success" && floorCue.staffId === staff.id;
    const activate = () => onSelectStaff(staff.id);
    const alertColor = unavailable ? "#687b76" : errorCue ||
      (assignedTaskError && floorMode !== "lounge")
      ? "#a83b45"
      : "#147451";

    return (
      <g
        key={staff.id}
        className={styles.characterHotspot}
        transform={`translate(${x} ${y})`}
        role="button"
        tabIndex={0}
        aria-label={`${staff.name}, ${staff.title}. Current status: ${status}. ${taskName}.`}
        aria-pressed={selectedStaffId === staff.id}
        onClick={activate}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activate();
          }
        }}
        onMouseEnter={() => onHoverStaff(staff.id)}
        onMouseLeave={() => onHoverStaff(null)}
        onFocus={() => onHoverStaff(staff.id)}
        onBlur={() => onHoverStaff(null)}
      >
        <title>{`${staff.name} — ${staff.title}. ${status}. ${taskName}. Select for responsibilities and task history.`}</title>
        <ellipse cx={center} cy={deskY + 45} rx={deskWidth * 0.57} ry="42" fill="#c6d6cf" opacity=".56" />
        <path
          d={`M${center - 29} ${deskY - 12}Q${center - 38} ${deskY - 22} ${center - 31} ${deskY - 35}Q${center} ${deskY - 49} ${center + 31} ${deskY - 35}Q${center + 38} ${deskY - 22} ${center + 29} ${deskY - 12}Z`}
          fill={leadership ? "#647c76" : "#748a83"}
        />
        <path d={`M${center - 22} ${deskY - 21}Q${center} ${deskY - 34} ${center + 22} ${deskY - 21}`} fill="none" stroke="#91aaa1" strokeWidth="3" />
        <g
          className={styles.walkingCharacter}
          transform={`translate(${center - 60 + characterX} ${personY + characterY})`}
        >
          <CharacterIllustration
            staff={staff}
            pose={successPose ? "success" : inLounge ? "lounge" : "desk"}
            expression={errorCue ? "angry" : "neutral"}
            walkDirection={
              leadership
                ? undefined
                : inLounge
                  ? "to-lounge"
                  : floorCue?.kind === "recall"
                    ? "to-desk"
                    : undefined
            }
          />
        </g>
        <path
          d={`M${center - deskWidth / 2 + 11} ${deskY + 9}L${center - deskWidth / 2 + 23} ${deskY + 55}L${center + deskWidth / 2 - 23} ${deskY + 55}L${center + deskWidth / 2 - 11} ${deskY + 9}Z`}
          fill="#9b785e"
        />
        <path
          d={`M${center - deskWidth / 2} ${deskY}L${center + deskWidth / 2} ${deskY}L${center + deskWidth / 2 - 10} ${deskY + 16}L${center - deskWidth / 2 + 10} ${deskY + 16}Z`}
          fill={leadership ? "#e4e6df" : "#f1f1eb"}
          stroke="#a9b5b0"
          strokeWidth="1.5"
        />
        <rect x={center - 24} y={deskY - 27} width="48" height="29" rx="4" fill="#344b4d" />
        <rect x={center - 20} y={deskY - 23} width="40" height="21" rx="2.5" fill="#b9ddd1" />
        <path d={`M${center - 14} ${deskY - 17}h18M${center - 14} ${deskY - 11}h12M${center - 14} ${deskY - 6}h16`} stroke="#588a7b" strokeWidth="2" strokeLinecap="round" />
        <path d={`M${center} ${deskY + 1}v5h12`} fill="none" stroke="#556663" strokeWidth="2" />
        {staff.id === "azhar" && (
          <g transform={`translate(${center - deskWidth / 2 + 23} ${deskY - 24})`}>
            <path d="M0 19h27v4H0z" fill="#d2b88a" />
            <path d="M5 18Q3 7 9 2Q17 5 15 18M14 18Q15 6 22 4Q27 11 22 18" fill="#719879" />
          </g>
        )}
        {staff.id === "khan" && (
          <g transform={`translate(${center + deskWidth / 2 - 49} ${deskY - 22})`}>
            <rect width="25" height="19" rx="2" fill="#e2c89d" />
            <path d="M5 5h15M5 10h11M5 15h13" stroke="#987e5e" strokeWidth="1.5" />
          </g>
        )}
        {staff.id !== "khan" && (
          <g transform={`translate(${center + deskWidth / 2 - 35} ${deskY - 31})`} aria-hidden="true">
            <ellipse cx="9" cy="31" rx="10" ry="3" fill="#a9b5b0" />
            <path d="M9 29V11Q9 6 14 6" fill="none" stroke="#7f8e89" strokeWidth="2" />
            <path d="M12 5Q18 -2 27 4L24 10H12Z" fill="#d7c08f" stroke="#8f8067" strokeWidth="1.3" />
          </g>
        )}
        {!leadership && (
          <g transform={`translate(${center + deskWidth / 2 + 13} ${deskY + 21})`} aria-hidden="true">
            <path d="M0 0h19l-2 27H2Z" fill="#869794" stroke="#5d706c" strokeWidth="1.5" />
            <path d="M-1 0h21" stroke="#4f6562" strokeWidth="3" strokeLinecap="round" />
          </g>
        )}
        <text x={center} y={labelY} textAnchor="middle" className={styles.floorPersonName}>{staff.name}</text>
        <text x={center} y={labelY + 17} textAnchor="middle" className={styles.floorPersonRole}>{staff.title}</text>
        <circle cx={center - 37} cy={labelY + 34} r="4" fill={statusTask ? statusColor : alertColor} />
        <text x={center - 27} y={labelY + 38} className={styles.floorPersonStatus}>{status}</text>
        {staff.id === "zainab" && (
          <text x={center} y={labelY + 55} textAnchor="middle" className={styles.floorDryRun}>SENDER · DRY-RUN ONLY</text>
        )}
        <rect x="3" y="0" width={width - 6} height={labelY + 60} fill="transparent" pointerEvents="all" />
      </g>
    );
  }

  return (
    <svg
      className={styles.officeFloor}
      viewBox="0 0 1600 1230"
      role="group"
      aria-label="Illustrated AI Khan office floor with eight interactive workstations, a central lounge, and live task statuses"
    >
      <defs>
        <linearGradient id="office-floor-ground" x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#edf2f2" />
          <stop offset="1" stopColor="#d7e1e4" />
        </linearGradient>
        <linearGradient id="office-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f8ffff" stopOpacity=".78" />
          <stop offset=".55" stopColor="#c6e2e4" stopOpacity=".46" />
          <stop offset="1" stopColor="#a4c6ca" stopOpacity=".58" />
        </linearGradient>
        <pattern id="office-floor-grid" width="72" height="72" patternUnits="userSpaceOnUse">
          <path d="M72 0H0V72" fill="none" stroke="#b8c8cc" strokeWidth="1" opacity=".32" />
        </pattern>
        <filter id="office-soft-shadow" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#334b51" floodOpacity=".14" />
        </filter>
      </defs>
      <rect x="0" y="0" width="1600" height="1230" fill="#d6e0e2" />
      <path d="M22 22H1578V1208H22Z" fill="url(#office-floor-ground)" stroke="#fff" strokeWidth="24" strokeLinejoin="round" />
      <path d="M34 34H1566V1196H34Z" fill="url(#office-floor-grid)" />
      <path d="M452 30V1200M1068 30V1200M30 704H452M1070 1044H1565" fill="none" stroke="#c0cdd0" strokeWidth="2" strokeDasharray="6 10" opacity=".75" />

      <g aria-hidden="true">
        <path d="M28 140H1572M28 1200H1572M28 140V1200M1572 140V1200" fill="none" stroke="#fff" strokeWidth="18" strokeLinejoin="round" />
        <path d="M455 380H1065V435M1065 525V590M1065 700V1044" fill="none" stroke="#fff" strokeWidth="15" strokeLinejoin="round" />
        <rect x="438" y="28" width="635" height="345" rx="10" fill="url(#office-glass)" stroke="#fff" strokeWidth="10" />
        <path d="M628 38V365M836 38V365M1040 38V365M446 260H1065" fill="none" stroke="#8eabb0" strokeWidth="3" opacity=".8" />
        <path d="M446 266H1065M633 42V255M841 42V255M1046 42V255" fill="none" stroke="#fff" strokeWidth="3" opacity=".85" />
        <rect x="884" y="83" width="136" height="78" rx="4" fill="#fafbf8" stroke="#9eafb0" strokeWidth="2" />
        <path d="M897 101h107M897 112h78M897 123h95M897 143h44" stroke="#9aafa8" strokeWidth="2" strokeLinecap="round" />
        <circle cx="1003" cy="147" r="4" fill="#d5aa67" />
        <path d="M28 765H454V1200H28Z" fill="#d9e3e1" fillOpacity=".58" stroke="#fff" strokeWidth="11" />
        <path d="M454 765V1200M28 765H454" fill="none" stroke="#9bb5b6" strokeWidth="3" />
        <path d="M191 765V805M260 765V805" stroke="#fff" strokeWidth="12" />
        <text x="56" y="800" className={styles.floorZoneLabel}>KHAN · PRIVATE OFFICE</text>
        <text x="470" y="64" className={styles.floorZoneLabel}>AZHAR · GLASS MANAGER CABIN</text>
        <text x="492" y="395" className={styles.floorZoneLabel}>SHARED LOUNGE</text>
        <text x="1114" y="160" className={styles.floorZoneLabel}>OPERATIONS DESKS</text>
        <text x="1114" y="183" className={styles.floorSubLabel}>SIX SCRIPT-BACKED EMPLOYEES</text>
      </g>

      <g aria-hidden="true" filter="url(#office-soft-shadow)">
        <rect x="60" y="44" width="230" height="72" rx="9" fill="#f8faf8" stroke="#b9c9c8" strokeWidth="2" />
        <rect x="75" y="55" width="58" height="47" rx="4" fill="#53686c" />
        <rect x="82" y="62" width="44" height="32" rx="2" fill="#23383d" />
        <path d="M88 70h31M88 78h24M88 86h34" stroke="#8dd2bd" strokeWidth="2" strokeLinecap="round" />
        <rect x="145" y="55" width="58" height="47" rx="4" fill="#53686c" />
        <rect x="152" y="62" width="44" height="32" rx="2" fill="#23383d" />
        <path d="M158 70h31M158 78h24M158 86h34" stroke="#8dd2bd" strokeWidth="2" strokeLinecap="round" />
        <rect x="215" y="55" width="58" height="47" rx="4" fill="#53686c" />
        <rect x="222" y="62" width="44" height="32" rx="2" fill="#23383d" />
        <path d="M228 70h31M228 78h24M228 86h34" stroke="#8dd2bd" strokeWidth="2" strokeLinecap="round" />
        <text x="60" y="132" className={styles.floorSubLabel}>SERVER RACKS</text>

        <rect x="322" y="47" width="53" height="91" rx="8" fill="#f7fbfa" stroke="#b7c8c8" strokeWidth="2" />
        <rect x="331" y="57" width="35" height="35" rx="4" fill="#d9edf0" stroke="#a5bec0" />
        <path d="M348 93v22M339 116h18M336 129h24" stroke="#719397" strokeWidth="3" strokeLinecap="round" />
        <path d="M348 94v10" stroke="#69adbb" strokeWidth="3" />
        <text x="311" y="158" className={styles.floorSubLabel}>WATER</text>

        <circle cx="1170" cy="82" r="31" fill="#fff" stroke="#9eafb1" strokeWidth="3" />
        <circle cx="1170" cy="82" r="3" fill="#52666b" />
        <path d="M1170 82V62M1170 82l15 9" stroke="#52666b" strokeWidth="3" strokeLinecap="round" />
        <text x="1141" y="130" className={styles.floorSubLabel}>10:10</text>

        <rect x="1357" y="34" width="165" height="112" rx="7" fill="#eef2ef" stroke="#b8c6c4" strokeWidth="3" />
        <path d="M1439 36V144M1360 41H1437M1442 41H1518" stroke="#a7b6b5" strokeWidth="2" />
        <circle cx="1426" cy="91" r="3" fill="#718983" />
        <circle cx="1452" cy="91" r="3" fill="#718983" />
        <text x="1386" y="166" className={styles.floorSubLabel}>DOUBLE ENTRY</text>

        <g transform="translate(88 1150)">
          <path d="M3 0h46l-6 28H9Z" fill="#c3a17e" />
          <path d="M12 5h28v18H12Z" fill="#f9faf7" />
          <path d="M17 11h18M17 16h13" stroke="#bac4bf" strokeWidth="2" />
        </g>
        <g transform="translate(370 874)">
          <ellipse cx="0" cy="0" rx="59" ry="37" fill="#fff" stroke="#aa8d70" strokeWidth="4" />
          <path d="M-39-5h19M7 10h24" stroke="#c9a981" strokeWidth="3" strokeLinecap="round" />
          <rect x="-16" y="-13" width="19" height="14" rx="2" fill="#f8f6ef" stroke="#bdc7c0" />
          <path d="M-12-8h11M-12-4h8" stroke="#abb8b2" strokeWidth="1.5" />
          <path d="M-43-48q-7-13 3-24q12 11 2 24m15 0q-3-18 12-27q8 17-6 27" fill="#7e9c83" stroke="#5b7a64" strokeWidth="2" />
          <path d="M-46-50h35v8h-35Z" fill="#ad8b70" />
        </g>

        <rect x="500" y="418" width="470" height="383" rx="28" fill="#d3cbc0" opacity=".62" />
        <rect x="512" y="430" width="446" height="359" rx="22" fill="#e8e2d7" stroke="#c4b8a8" strokeWidth="2" />
        <path d="M522 442H948M522 778H948" stroke="#d4c9ba" strokeWidth="2" strokeDasharray="3 8" />
        <rect x="599" y="406" width="258" height="75" rx="23" fill="#879c91" stroke="#60776d" strokeWidth="3" />
        <rect x="615" y="415" width="226" height="48" rx="14" fill="#a9bdb1" />
        <path d="M620 466v19M836 466v19" stroke="#725f51" strokeWidth="6" strokeLinecap="round" />
        <rect x="620" y="554" width="221" height="74" rx="13" fill="#bd9b7d" stroke="#98795f" strokeWidth="3" />
        <path d="M642 567h177M642 577h127" stroke="#d7c0a5" strokeWidth="3" strokeLinecap="round" />
        <rect x="885" y="405" width="58" height="70" rx="9" fill="#f5f8f6" stroke="#a8bcba" strokeWidth="2" />
        <rect x="896" y="415" width="36" height="24" rx="4" fill="#d6ebed" />
        <path d="M914 440v14M905 455h19M899 466h31" stroke="#759294" strokeWidth="3" strokeLinecap="round" />
        <rect x="520" y="408" width="55" height="64" rx="7" fill="#f4f7f5" stroke="#a5b8b4" strokeWidth="2" />
        <rect x="529" y="417" width="37" height="25" rx="4" fill="#40595a" />
        <path d="M534 424h27M534 431h20" stroke="#b6e4d4" strokeWidth="2" />
        <path d="M537 450h21l-3 13h-15Z" fill="#c59d76" />
        <text x="524" y="489" className={styles.floorSubLabel}>COFFEE</text>
      </g>

      <g aria-hidden="true">
        <path d="M74 692q-14-23 4-40q17 17 2 40m10 0q-5-29 17-41q11 23-8 41m0 0H73" fill="#789981" stroke="#5f8068" strokeWidth="2" />
        <path d="M1195 1128q-14-23 4-40q17 17 2 40m10 0q-5-29 17-41q11 23-8 41m0 0h-26" fill="#789981" stroke="#5f8068" strokeWidth="2" />
        <path d="M1034 683q-14-23 4-40q17 17 2 40m10 0q-5-29 17-41q11 23-8 41m0 0h-26" fill="#789981" stroke="#5f8068" strokeWidth="2" />
        <rect x="80" y="664" width="30" height="28" rx="4" fill="#aa8b70" />
        <rect x="1207" y="1100" width="30" height="28" rx="4" fill="#aa8b70" />
        <rect x="1022" y="655" width="30" height="28" rx="4" fill="#aa8b70" />
        <path d="M74 847v-54M74 795l-17-19M74 795l17-19M74 808l-18 17M74 808l18 17" fill="none" stroke="#6a7774" strokeWidth="4" strokeLinecap="round" />
        <path d="M56 777q8-11 17 0l-2 23H57ZM90 777q-8-11-17 0l2 23h14Z" fill="#a87d73" stroke="#815f59" strokeWidth="1.5" />
      </g>

      {drawStation(OFFICE_STAFF[0], STAFF_STATIONS.azhar.x, STAFF_STATIONS.azhar.y, STAFF_STATIONS.azhar.width, true)}
      {drawStation(OFFICE_STAFF[1], STAFF_STATIONS.khan.x, STAFF_STATIONS.khan.y, STAFF_STATIONS.khan.width, true)}
      {drawStation(OFFICE_STAFF[2], STAFF_STATIONS.ali.x, STAFF_STATIONS.ali.y, STAFF_STATIONS.ali.width)}
      {drawStation(OFFICE_STAFF[3], STAFF_STATIONS.ayesha.x, STAFF_STATIONS.ayesha.y, STAFF_STATIONS.ayesha.width)}
      {drawStation(OFFICE_STAFF[4], STAFF_STATIONS.hassan.x, STAFF_STATIONS.hassan.y, STAFF_STATIONS.hassan.width)}
      {drawStation(OFFICE_STAFF[5], STAFF_STATIONS.sara.x, STAFF_STATIONS.sara.y, STAFF_STATIONS.sara.width)}
      {drawStation(OFFICE_STAFF[6], STAFF_STATIONS.zainab.x, STAFF_STATIONS.zainab.y, STAFF_STATIONS.zainab.width)}
      {drawStation(OFFICE_STAFF[7], STAFF_STATIONS.zainab.x, STAFF_STATIONS.zainab.y, STAFF_STATIONS.zainab.width)}
      {floorMode === "lounge" && !floorCue && (
        <g className={styles.loungeBanter} aria-label="Casual lounge chat, not a work-status message: Anyone for coffee?">
          <path d="M686 389h204q10 0 10 10v28q0 10-10 10h-111l-10 12-10-12h-73q-10 0-10-10v-28q0-10 10-10Z" fill="#fff" stroke="#a9b9b2" strokeWidth="2" />
          <text x="704" y="416" className={styles.floorCueCopy}>Anyone for coffee?</text>
        </g>
      )}
      {floorCue && (
        <g
          key={floorCue.sequence}
          className={styles.floorCueBubble}
          transform={`translate(${floorCue.kind === "success" ? 880 : 900} ${floorCue.kind === "success" ? 325 : 350})`}
          role="status"
          aria-live="polite"
        >
          <path d="M0 0h282q12 0 12 12v45q0 12-12 12h-128l-12 17-12-17H12Q0 69 0 57Z" fill={floorCue.kind === "success" ? "#e5f6ed" : "#fff0ed"} stroke={floorCue.kind === "success" ? "#71ae8f" : "#d5978d"} strokeWidth="2" />
          <text x="17" y="25" className={styles.floorCueTitle}>{floorCue.kind === "success" ? "TASK COMPLETE" : "KHAN · CHECK IN"}</text>
          <text x="17" y="48" className={styles.floorCueCopy}>{floorCue.message}</text>
        </g>
      )}
    </svg>
  );
}

void LegacyOfficeFloor;

function PitchDraftEditor({
  leadName,
  email,
  initialSubject,
  initialBody,
  sourceTaskId,
  revision,
  onSaved,
}: {
  leadName: string;
  email: string;
  initialSubject: string;
  initialBody: string;
  sourceTaskId?: string;
  revision: number;
  onSaved: () => void;
}) {
  const id = useId();
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setSubject(initialSubject);
    setBody(initialBody);
    setSaved(false);
    setError("");
    setFeedback("");
    setLoading(true);
    const params = new URLSearchParams({ lead_name: leadName });
    if (sourceTaskId) params.set("source_task_id", sourceTaskId);
    void requestJson(`/api/office/drafts?${params}`, { signal: controller.signal })
      .then((payload) => {
        const draft = parsePitchDraft(payload);
        if (draft) {
          setSubject(draft.subject);
          setBody(draft.body);
          setSaved(draft.saved);
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Could not load pitch draft.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [leadName, initialSubject, initialBody, sourceTaskId, revision]);

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setFeedback("");
    try {
      const payload: {
        lead_name: string;
        email: string;
        subject: string;
        body: string;
        source_task_id?: string;
      } = { lead_name: leadName, email, subject, body };
      if (sourceTaskId) payload.source_task_id = sourceTaskId;
      const result = await requestJson("/api/office/drafts", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Desk": "1" },
        body: JSON.stringify(payload),
      });
      const draft = parsePitchDraft(result);
      if (!draft?.saved) throw new Error("The office API did not confirm the saved draft.");
      setSubject(draft.subject);
      setBody(draft.body);
      setSaved(true);
      setFeedback("Draft saved to SQLite.");
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save pitch draft.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.pitchEditor} onSubmit={saveDraft}>
      <div className={styles.pitchEditorHeading}>
        <strong>Pitch draft</strong>
        <span>{loading ? "Loading…" : saved ? "Saved draft" : "Generated preview"}</span>
      </div>
      <label className={styles.workspaceField} htmlFor={`${id}-subject`}>Subject</label>
      <input
        className={styles.pitchInput}
        id={`${id}-subject`}
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
        maxLength={500}
        required
      />
      <label className={styles.workspaceField} htmlFor={`${id}-body`}>Full message</label>
      <textarea
        className={styles.pitchTextarea}
        id={`${id}-body`}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        maxLength={12_000}
        rows={9}
        required
      />
      {error && <p className={styles.workspaceError} role="alert">{error}</p>}
      {feedback && <p className={styles.workspaceFeedback} role="status">{feedback}</p>}
      <button
        className={styles.workspacePrimaryButton}
        type="submit"
        disabled={loading || saving || !subject.trim() || !body.trim()}
      >
        {saving ? "Saving draft…" : "Save draft"}
      </button>
    </form>
  );
}

function CountUp({ value }: { value: number }) {
  const motionValue = useMotionValue(0);
  const springValue = useSpring(motionValue, { stiffness: 70, damping: 20 });
  const displayValue = useTransform(springValue, (current) => Math.round(current).toLocaleString());
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    motionValue.set(value);
  }, [motionValue, value]);

  return reduceMotion
    ? <span>{value.toLocaleString()}</span>
    : <motion.span>{displayValue}</motion.span>;
}

export function OfficeClient() {
  const { resolvedTheme, setTheme } = useTheme();
  const [activePage, setActivePage] = useState<PageId>("overview");
  const [mobileInboxOpen, setMobileInboxOpen] = useState(false);
  const [themeMounted, setThemeMounted] = useState(false);
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [editingPitchTaskId, setEditingPitchTaskId] = useState<string | null>(null);
  const [chatReadThrough, setChatReadThrough] = useState<Partial<Record<StaffId, string>>>({});
  const [tasks, setTasks] = useState<OfficeTask[]>([]);
  const [events, setEvents] = useState<OfficeEvent[]>([]);
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [prospectActivities, setProspectActivities] = useState<ProspectActivity[]>([]);
  const [prospectActivityRevision, setProspectActivityRevision] = useState(0);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [taskDetail, setTaskDetail] = useState<OfficeTask | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState<StaffId>("khan");
  const [employeeChats, setEmployeeChats] = useState<EmployeeChats>({});
  const [chatDraft, setChatDraft] = useState("");
  const [pendingChatTask, setPendingChatTask] = useState<PendingChatTask | null>(null);
  const [chatSubmitting, setChatSubmitting] = useState(false);
  const [chatStorageReady, setChatStorageReady] = useState(false);
  const [chatStorageError, setChatStorageError] = useState("");
  const [hoveredStaffId, setHoveredStaffId] = useState<StaffId | null>(null);
  const [floorMode, setFloorMode] = useState<FloorMode>("desks");
  const [floorCue, setFloorCue] = useState<FloorCue | null>(null);
  const [azharPosePlaceholder] = useState(true);
  const [selectedProspectId, setSelectedProspectId] = useState<number | null>(null);
  const [selectedLeadName, setSelectedLeadName] = useState("");
  const [prospectSearch, setProspectSearch] = useState("");
  const [prospectStatusFilter, setProspectStatusFilter] = useState("all");
  const [prospectCategoryFilter, setProspectCategoryFilter] = useState("all");
  const [leadSearch, setLeadSearch] = useState("");
  const [leadStatusFilter, setLeadStatusFilter] = useState("all");
  const [leadCategoryFilter, setLeadCategoryFilter] = useState("all");
  const [leadEmailOnly, setLeadEmailOnly] = useState(false);
  const [leadScoreMin, setLeadScoreMin] = useState(0);
  const [discoveryCity, setDiscoveryCity] = useState("Lahore");
  const [discoveryArea, setDiscoveryArea] = useState("");
  const [discoveryCategory, setDiscoveryCategory] = useState("restaurant");
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [loading, setLoading] = useState(true);
  const [backendError, setBackendError] = useState("");
  const [prospectLoading, setProspectLoading] = useState(true);
  const [prospectActivityLoading, setProspectActivityLoading] = useState(false);
  const [prospectActivityError, setProspectActivityError] = useState("");
  const [prospectError, setProspectError] = useState("");
  const [prospectActionError, setProspectActionError] = useState("");
  const [prospectFeedback, setProspectFeedback] = useState("");
  const [prospectFormOpen, setProspectFormOpen] = useState(false);
  const [prospectSaving, setProspectSaving] = useState(false);
  const [updatingProspectId, setUpdatingProspectId] = useState<number | null>(null);
  const [leadsLoading, setLeadsLoading] = useState(true);
  const [leadsError, setLeadsError] = useState("");
  const [leadActionError, setLeadActionError] = useState("");
  const [leadFeedback, setLeadFeedback] = useState("");
  const [optingOutEmail, setOptingOutEmail] = useState("");
  const [pitchDraftRevision, setPitchDraftRevision] = useState(0);
  const selectedTaskIdRef = useRef<string | null>(null);
  const refreshPromiseRef = useRef<Promise<void> | null>(null);
  const lastRecoveryRef = useRef(0);
  const floorCueTimerRef = useRef<number | null>(null);
  const floorCueSequenceRef = useRef(0);
  const floorCueEventsRef = useRef(new Set<string>());
  const chatResponseRequestsRef = useRef(new Set<string>());
  const reduceMotion = useReducedMotion();

  useEffect(() => setThemeMounted(true), []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) setEmployeeChats(parseEmployeeChats(JSON.parse(saved)));
      setChatStorageReady(true);
    } catch {
      setChatStorageError("Saved chat history could not be read; the stored data was left unchanged.");
    }
  }, []);

  useEffect(() => {
    if (!chatStorageReady) return;
    try {
      window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(employeeChats));
      setChatStorageError("");
    } catch {
      setChatStorageError("Chat history could not be saved in this browser.");
    }
  }, [employeeChats, chatStorageReady]);

  const showFloorCue = useCallback((cue: Omit<FloorCue, "sequence">) => {
    setFloorMode("desks");
    setFloorCue({ ...cue, sequence: ++floorCueSequenceRef.current });
    if (floorCueTimerRef.current !== null) window.clearTimeout(floorCueTimerRef.current);
    floorCueTimerRef.current = window.setTimeout(() => {
      setFloorCue(null);
      floorCueTimerRef.current = null;
    }, cue.kind === "success" ? 1_600 : 2_400);
  }, []);

  const refreshProspects = useCallback(async () => {
    try {
      const latestProspects = parseProspectList(await requestJson("/api/prospects"));
      setProspects(latestProspects.filter((prospect) => !prospect.isDemo));
      setProspectActivityRevision((revision) => revision + 1);
      setProspectError("");
    } catch (error) {
      setProspectError(error instanceof Error ? error.message : "Could not load prospects.");
    } finally {
      setProspectLoading(false);
    }
  }, []);

  const refreshLeads = useCallback(async () => {
    try {
      const latestLeads = parseLeadList(await requestJson("/api/local/leads"));
      setLeads(latestLeads);
      setLeadsError("");
    } catch (error) {
      setLeadsError(error instanceof Error ? error.message : "Could not load script leads.");
    } finally {
      setLeadsLoading(false);
    }
  }, []);

  const refreshTaskList = useCallback(async (): Promise<OfficeTask[] | null> => {
    try {
      const latestTasks = parseTaskList(await requestJson("/api/office/tasks"));
      setTasks(latestTasks);
      setBackendError("");
      if (!selectedTaskIdRef.current && latestTasks[0]) {
        selectedTaskIdRef.current = latestTasks[0].id;
        setSelectedTaskId(latestTasks[0].id);
      }
      return latestTasks;
    } catch (error) {
      setBackendError(
        error instanceof Error ? error.message : "Could not connect to the office backend.",
      );
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSnapshot = useCallback((): Promise<void> => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    const refresh = (async () => {
      const latestTasks = await refreshTaskList();
      if (!latestTasks) return;

      const eventResults = await Promise.all(
        latestTasks.slice(0, 20).map(async (task) => {
          try {
            const result = await requestJson(
              `/api/office/tasks/${encodeURIComponent(task.id)}/events`,
            );
            return parseEventList(result);
          } catch (error) {
            setBackendError(
              error instanceof Error ? error.message : "Could not reload persisted task events.",
            );
            return [];
          }
        }),
      );
      setEvents((current) => mergeEvents(current, eventResults.flat()));
    })()
      .finally(() => {
        refreshPromiseRef.current = null;
      });
    refreshPromiseRef.current = refresh;
    return refresh;
  }, [refreshTaskList]);

  useEffect(() => {
    void refreshSnapshot();
    const eventSource = new EventSource("/api/office/events");
    eventSource.onopen = () => {
      setConnection("connected");
      void refreshSnapshot();
    };
    eventSource.onerror = () => {
      setConnection("reconnecting");
      const now = Date.now();
      if (now - lastRecoveryRef.current > 4_000) {
        lastRecoveryRef.current = now;
        void refreshSnapshot();
      }
    };
    eventSource.addEventListener("task", (rawEvent: Event) => {
      try {
        const eventValue: unknown = JSON.parse((rawEvent as MessageEvent<string>).data);
        if (!isOfficeEvent(eventValue)) {
          throw new Error("The office event had an invalid format.");
        }
        const event = eventValue;
        setEvents((current) => mergeEvents(current, [event]));
        if (event.type !== "output") {
          void refreshTaskList().then((latestTasks) => {
            const task = latestTasks?.find((item) => item.id === event.task_id);
            if (!task) return;
            const cueType = event.type === "queued" || event.type === "assigned"
              ? "recall"
              : event.type === "failed" || event.type === "timed_out" || event.type === "interrupted"
                ? "recall"
                : event.type === "completed" && task.status === "completed"
                  ? "success"
                  : null;
            if (!cueType) return;
            const cueKey = `${event.task_id}:${cueType}`;
            if (floorCueEventsRef.current.has(cueKey)) return;
            floorCueEventsRef.current.add(cueKey);
            const employee = EMPLOYEES.find((item) => item.task === task.task);
            showFloorCue({
              kind: cueType,
              taskId: task.id,
              staffId: cueType === "success" ? OFFICE_STAFF.find((staff) => staff.task === task.task)?.id : undefined,
              message: cueType === "success"
                ? `${employee?.name ?? "The team"} completed ${TASK_LABELS[task.task]}.`
                : "Sab apni seat par!",
            });
          });
        }
      } catch {
        setBackendError("Received an unreadable event from the office backend.");
      }
    });
    return () => eventSource.close();
  }, [refreshSnapshot, refreshTaskList, refreshProspects, showFloorCue]);

  useEffect(() => {
    void refreshProspects();
  }, [refreshProspects]);

  useEffect(() => {
    void refreshLeads();
  }, [refreshLeads]);

  useEffect(() => {
    if (!selectedTaskId) {
      setTaskDetail(null);
      return;
    }
    const controller = new AbortController();
    void requestJson(
      `/api/office/tasks/${encodeURIComponent(selectedTaskId)}`,
      { signal: controller.signal },
    )
      .then((payload) => setTaskDetail(parseTaskDetails(payload)))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setBackendError(
            error instanceof Error ? error.message : "Could not load task details.",
          );
        }
      });
    return () => controller.abort();
  }, [selectedTaskId, tasks]);

  useEffect(() => {
    const alreadyAnswered = new Set(
      Object.values(employeeChats)
        .flat()
        .flatMap((message) => message?.responseForTaskId ? [message.responseForTaskId] : []),
    );
    for (const [staffId, messages] of Object.entries(employeeChats)) {
      if (!messages) continue;
      for (const message of messages) {
        const taskId = message.taskId;
        if (!taskId || alreadyAnswered.has(taskId) || chatResponseRequestsRef.current.has(taskId)) {
          continue;
        }
        const listedTask = tasks.find((task) => task.id === taskId);
        if (!listedTask || !TERMINAL_STATUSES.has(listedTask.status)) continue;
        chatResponseRequestsRef.current.add(taskId);
        void requestJson(`/api/office/tasks/${encodeURIComponent(taskId)}`)
          .then((payload) => {
            const completedTask = parseTaskDetails(payload);
            const response = taskResponseMessage(completedTask);
            const responseMessage: ChatMessage = {
              id: crypto.randomUUID(),
              role: "assistant",
              content: response,
              createdAt: new Date().toISOString(),
              taskId,
              responseForTaskId: taskId,
            };
            setEmployeeChats((current) => {
              const chat = current[staffId as StaffId] ?? [];
              if (chat.some((item) => item.responseForTaskId === taskId)) return current;
              return {
                ...current,
                [staffId]: [
                  ...chat.map((item) => item.taskId === taskId ? { ...item, taskId: undefined } : item),
                  responseMessage,
                ].slice(-CHAT_LIMIT_PER_EMPLOYEE),
              };
            });
          })
          .catch((error: unknown) => {
            const failureMessage: ChatMessage = {
              id: crypto.randomUUID(),
              role: "assistant",
              content: `Could not retrieve the real task result: ${
                error instanceof Error ? error.message : "Office request failed."
              }`,
              createdAt: new Date().toISOString(),
              responseForTaskId: taskId,
            };
            setEmployeeChats((current) => {
              const chat = current[staffId as StaffId] ?? [];
              if (chat.some((item) => item.responseForTaskId === taskId)) return current;
              return {
                ...current,
                [staffId]: [
                  ...chat,
                  failureMessage,
                ].slice(-CHAT_LIMIT_PER_EMPLOYEE),
              };
            });
          });
      }
    }
  }, [employeeChats, tasks]);

  const recentTasks = useMemo(
    () => [...tasks].sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)),
    [tasks],
  );
  const activityByMonth = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
      return {
        year: date.getFullYear(),
        month: date.getMonth(),
        label: date.toLocaleString(undefined, { month: "short" }),
        leads: 0,
        withEmail: 0,
        goodLeads: 0,
        ready: 0,
        tasks: 0,
      };
    });
    const monthFor = (value: string) => {
      const dateParts = /^(\d{4})-(\d{2})/.exec(value);
      if (dateParts) {
        const year = Number(dateParts[1]);
        const month = Number(dateParts[2]) - 1;
        return months.find((entry) => entry.year === year && entry.month === month);
      }
      const date = new Date(value);
      if (!Number.isFinite(date.getTime())) return undefined;
      return months.find((month) => month.year === date.getUTCFullYear() && month.month === date.getUTCMonth());
    };

    for (const lead of leads) {
      const month = monthFor(lead.date);
      if (!month) continue;
      month.leads += 1;
      if (lead.email || lead.all_emails.length) month.withEmail += 1;
      if (lead.score !== null && lead.score >= 75) month.goodLeads += 1;
      if (lead.status === "ready") month.ready += 1;
    }
    for (const task of tasks) {
      const month = monthFor(task.created_at);
      if (month) month.tasks += 1;
    }
    return months;
  }, [leads, tasks]);
  const latestTasksByType = useMemo(() => {
    const latest = new Map<TaskType, OfficeTask>();
    for (const task of recentTasks) {
      if (!latest.has(task.task)) latest.set(task.task, task);
    }
    return latest;
  }, [recentTasks]);
  const activeTask = recentTasks.find((task) => !TERMINAL_STATUSES.has(task.status)) ?? null;
  const activeTaskKey = activeTask ? `${activeTask.id}:${activeTask.status}` : null;
  useEffect(() => {
    if (connection !== "connected" || loading || activeTaskKey !== null || floorCue) {
      setFloorMode("desks");
      return;
    }
    const idleTimer = window.setTimeout(() => setFloorMode("lounge"), 5_000);
    return () => window.clearTimeout(idleTimer);
  }, [connection, loading, activeTaskKey, floorCue]);

  useEffect(() => () => {
    if (floorCueTimerRef.current !== null) window.clearTimeout(floorCueTimerRef.current);
  }, []);

  const displayedStaff = OFFICE_STAFF.find(
    (staff) => staff.id === (hoveredStaffId ?? selectedStaffId),
  ) ?? OFFICE_STAFF[1];
  const displayedStaffTask = displayedStaff.task
    ? latestTasksByType.get(displayedStaff.task) ?? null
    : null;
  const displayedEmployeeTask = displayedStaffTask &&
    !TERMINAL_STATUSES.has(displayedStaffTask.status)
    ? displayedStaffTask
    : null;
  const displayedStaffStatus = connection !== "connected"
    ? "Status unavailable · backend offline"
    : displayedStaff.id === "azhar"
      ? activeTask ? `Working · team ${STATUS_LABELS[activeTask.status].toLowerCase()}` : "Idle · no active task"
      : displayedStaff.id === "khan"
        ? floorCue?.kind === "recall"
          ? "Alert · team recalled"
          : activeTask ? `Coordinating · ${STATUS_LABELS[activeTask.status]}` : "Idle · awaiting command"
        : displayedEmployeeTask
          ? `${STATUS_LABELS[displayedEmployeeTask.status]} · ${TASK_LABELS[displayedEmployeeTask.task]}`
          : displayedStaffTask &&
              (displayedStaffTask.status === "failed" ||
                displayedStaffTask.status === "timed_out" ||
                displayedStaffTask.status === "interrupted")
            ? floorMode === "lounge"
              ? `Idle · last run ${STATUS_LABELS[displayedStaffTask.status].toLowerCase()}`
              : `Alert · ${STATUS_LABELS[displayedStaffTask.status]}`
            : floorMode === "lounge"
              ? "Idle · in lounge"
              : "Idle · no assigned task";
  const displayedStaffStatusTask = connection !== "connected"
    ? null
    : floorMode === "lounge" && !displayedEmployeeTask
      ? null
      : displayedStaff.task ? displayedStaffTask : activeTask;
  const displayedStaffHistory = displayedStaff.task
    ? recentTasks.filter((task) => task.task === displayedStaff.task).slice(0, 5)
    : recentTasks.slice(0, 5);
  const chatStaff = OFFICE_STAFF.find((staff) => staff.id === selectedStaffId) ??
    OFFICE_STAFF.find((staff) => staff.id === "khan")!;
  const activeChatMessages = chatStaff ? employeeChats[chatStaff.id] ?? [] : [];

  function chooseTask(taskId: string) {
    selectedTaskIdRef.current = taskId;
    setSelectedTaskId(taskId);
  }

  function chooseStaff(staffId: StaffId) {
    setSelectedStaffId(staffId);
    setHoveredStaffId(null);
    setChatDraft("");
    if (staffId !== "azhar") {
      setActivePage("inbox");
      setMobileInboxOpen(true);
      const latestMessage = employeeChats[staffId]?.at(-1)?.createdAt;
      if (latestMessage) {
        setChatReadThrough((current) => ({ ...current, [staffId]: latestMessage }));
      }
    }
  }

  useEffect(() => {
    if (activePage !== "inbox" || !mobileInboxOpen) return;
    const messages = employeeChats[selectedStaffId] ?? [];
    const latestMessage = messages[messages.length - 1]?.createdAt;
    if (latestMessage) {
      setChatReadThrough((current) => ({ ...current, [selectedStaffId]: latestMessage }));
    }
  }, [activePage, employeeChats, mobileInboxOpen, selectedStaffId]);

  function appendChatMessage(staffId: StaffId, message: ChatMessage) {
    setEmployeeChats((current) => ({
      ...current,
      [staffId]: [...(current[staffId] ?? []), message].slice(-CHAT_LIMIT_PER_EMPLOYEE),
    }));
  }

  function updateChatMessage(
    staffId: StaffId,
    messageId: string,
    update: Partial<ChatMessage>,
  ) {
    setEmployeeChats((current) => ({
      ...current,
      [staffId]: (current[staffId] ?? []).map((message) =>
        message.id === messageId ? { ...message, ...update } : message,
      ),
    }));
  }

  async function submitChatTask(pending: PendingChatTask) {
    setChatSubmitting(true);
    try {
      const body: {
        task: TaskType;
        lead_name?: string;
        city?: string;
        area?: string;
        category?: string;
      } = { task: pending.task };
      if (pending.task === "pitch" && pending.leadName) {
        body.lead_name = pending.leadName;
      }
      if (pending.task === "discover") {
        if (pending.city) body.city = pending.city;
        if (pending.area) body.area = pending.area;
        if (pending.category) body.category = pending.category;
      }
      const payload = await requestJson("/api/office/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Desk": "1" },
        body: JSON.stringify(body),
      });
      const task = parseTaskDetails(payload);
      updateChatMessage(pending.staffId, pending.messageId, { taskId: task.id });
      setTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
      chooseTask(task.id);
      void refreshSnapshot();
    } catch (error) {
      appendChatMessage(pending.staffId, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: error instanceof Error ? error.message : "The task could not be submitted.",
        createdAt: new Date().toISOString(),
      });
    } finally {
      setChatSubmitting(false);
    }
  }

  async function submitEmployeeChat(event: FormEvent<HTMLFormElement>, staffOverride?: StaffId) {
    event.preventDefault();
    const message = chatDraft.trim();
    if (!message || chatSubmitting || pendingChatTask) return;
    const staffId = staffOverride ?? selectedStaffId;
    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: message,
      createdAt: new Date().toISOString(),
    };
    appendChatMessage(staffId, userMessage);
    setChatDraft("");

    if (staffId === "khan" && /\b(completed|done|finished|complete|mukammal|ho chuke|ho gaya)\b/i.test(message)) {
      const completed = recentTasks.filter((task) => task.status === "completed").slice(0, 10);
      appendChatMessage("khan", {
        id: crypto.randomUUID(),
        role: "assistant",
        content: completed.length
          ? `Completed tasks:\n${completed.map((task) => `- ${TASK_LABELS[task.task]}: ${task.id.slice(0, 8)} · ${formatDateTime(task.completed_at)}`).join("\n")}`
          : "Koi completed task abhi recorded nahi hai.",
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const task = classifyChatCommand(message);
    if (!task) {
      appendChatMessage(staffId, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: staffId === "khan"
          ? "Apna task clear likhein, jaise Lahore ke clinics find karo ya leads ke emails nikalo."
          : "Yeh mera kaam nahi, Khan ya sahi employee se kahein.",
        createdAt: new Date().toISOString(),
      });
      return;
    }

    const staff = OFFICE_STAFF.find((item) => item.id === staffId);
    if (staffId !== "khan" && staff?.task !== task) {
      appendChatMessage(staffId, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "Yeh mera kaam nahi, Khan ya sahi employee se kahein.",
        createdAt: new Date().toISOString(),
      });
      return;
    }

    let targetStaffId = staffId;
    let targetMessageId = userMessage.id;
    if (staffId === "khan") {
      const employee = OFFICE_STAFF.find((item) => item.task === task);
      if (!employee) {
        appendChatMessage("khan", {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "Yeh mera kaam nahi, Khan ya sahi employee se kahein.",
          createdAt: new Date().toISOString(),
        });
        return;
      }
      targetStaffId = employee.id;
      const targetMessage: ChatMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content: message,
        createdAt: new Date().toISOString(),
      };
      targetMessageId = targetMessage.id;
      appendChatMessage(employee.id, targetMessage);
      appendChatMessage("khan", {
        id: crypto.randomUUID(),
        role: "assistant",
        content: `${employee.name} ko task route kiya. Result uski private chat mein aaye ga.`,
        createdAt: new Date().toISOString(),
      });
    }

    const discovery = task === "discover" ? parseDiscoveryCommand(message) : {};
    const pending: PendingChatTask = {
      staffId: targetStaffId,
      task,
      messageId: targetMessageId,
      ...(discovery.city ? { city: discovery.city } : {}),
      ...(discovery.area ? { area: discovery.area } : {}),
      ...(discovery.category ? { category: discovery.category } : {}),
      ...(task === "pitch" && selectedLeadName.trim()
        ? { leadName: selectedLeadName.trim() }
        : {}),
    };
    if (task === "send") {
      setPendingChatTask(pending);
      chooseStaff(targetStaffId);
      appendChatMessage(targetStaffId, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "Zainab ka sirf dry-run chalega; koi email send nahi hogi. Task queue karne ki tasdeeq karein.",
        createdAt: new Date().toISOString(),
      });
      return;
    }
    await submitChatTask(pending);
  }

  function confirmChatTask() {
    if (!pendingChatTask || chatSubmitting) return;
    const pending = pendingChatTask;
    setPendingChatTask(null);
    void submitChatTask(pending);
  }

  function cancelChatTask() {
    if (!pendingChatTask) return;
    appendChatMessage(pendingChatTask.staffId, {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "The dry-run task was not submitted.",
      createdAt: new Date().toISOString(),
    });
    setPendingChatTask(null);
  }

  async function runWorkflowTask(taskType: TaskType) {
    if (taskType === "send" && !window.confirm("Queue Zainab's dry-run? No email will be sent.")) {
      return;
    }
    const employee = OFFICE_STAFF.find((staff) => staff.task === taskType);
    if (!employee) return;
    const chatMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: `Workflow run requested: ${TASK_LABELS[taskType]}.`,
      createdAt: new Date().toISOString(),
    };
    appendChatMessage(employee.id, chatMessage);
    try {
      const body: {
        task: TaskType;
        lead_name?: string;
        city?: string;
        area?: string;
        category?: string;
      } = { task: taskType };
      if (taskType === "pitch" && selectedLeadName.trim()) {
        body.lead_name = selectedLeadName.trim();
      }
      if (taskType === "discover") {
        body.city = discoveryCity.trim() || "Lahore";
        if (discoveryCategory) body.category = discoveryCategory;
        if (discoveryArea) body.area = discoveryArea;
      }
      const payload = await requestJson("/api/office/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Desk": "1" },
        body: JSON.stringify(body),
      });
      const task = parseTaskDetails(payload);
      updateChatMessage(employee.id, chatMessage.id, { taskId: task.id });
      setTasks((current) => [task, ...current.filter((item) => item.id !== task.id)]);
      chooseTask(task.id);
      setBackendError("");
      void refreshSnapshot();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not queue workflow task.";
      appendChatMessage(employee.id, {
        id: crypto.randomUUID(),
        role: "assistant",
        content: message,
        createdAt: new Date().toISOString(),
      });
      setBackendError(message);
    }
  }

  const realProspects = useMemo(
    () => prospects.filter((prospect) => !prospect.isDemo),
    [prospects],
  );

  const filteredProspects = useMemo(() => {
    const query = prospectSearch.trim().toLocaleLowerCase();
    return realProspects.filter((prospect) => {
      const matchesQuery = !query ||
        [prospect.name, prospect.category, prospect.city, prospect.email, prospect.phone]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query);
      return matchesQuery &&
        (prospectStatusFilter === "all" || prospect.status === prospectStatusFilter) &&
        (prospectCategoryFilter === "all" || prospect.category.trim().toLocaleLowerCase() === prospectCategoryFilter);
    });
  }, [realProspects, prospectSearch, prospectStatusFilter, prospectCategoryFilter]);

  const selectedProspect = filteredProspects.find(
    (prospect) => prospect.id === selectedProspectId,
  ) ?? filteredProspects[0] ?? null;
  const selectedProspectActivityId = selectedProspect?.id ?? null;

  useEffect(() => {
    if (selectedProspectActivityId === null) {
      setProspectActivities([]);
      setProspectActivityLoading(false);
      setProspectActivityError("");
      return;
    }
    const controller = new AbortController();
    setProspectActivities([]);
    setProspectActivityLoading(true);
    setProspectActivityError("");
    void requestJson(`/api/prospects/${selectedProspectActivityId}/activity`, {
      signal: controller.signal,
    })
      .then((payload) => setProspectActivities(parseProspectActivity(payload)))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setProspectActivityError(
            cause instanceof Error ? cause.message : "Could not load prospect activity.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setProspectActivityLoading(false);
      });
    return () => controller.abort();
  }, [selectedProspectActivityId, prospectActivityRevision]);

  const leadCategoryCounts = countLeadsByCategory(leads);

  const filteredLeads = useMemo(() => {
    const query = leadSearch.trim().toLocaleLowerCase();
    return leads.filter((lead) => {
      const matchesQuery = !query ||
        [lead.name, lead.category, lead.email, ...lead.all_emails, lead.phone, lead.website, lead.address]
          .join(" ")
          .toLocaleLowerCase()
          .includes(query);
      return matchesQuery &&
        (!leadEmailOnly || Boolean(lead.email || lead.all_emails.length)) &&
        (leadScoreMin === 0 || (lead.score !== null && lead.score >= leadScoreMin)) &&
        (leadStatusFilter === "all" || lead.status === leadStatusFilter) &&
        (leadCategoryFilter === "all" ||
          lead.category.trim().toLocaleLowerCase() === leadCategoryFilter);
    }).sort((left, right) => right.priority_score - left.priority_score);
  }, [leads, leadSearch, leadEmailOnly, leadScoreMin, leadStatusFilter, leadCategoryFilter]);

  const selectedLead = filteredLeads.find((lead) => lead.name === selectedLeadName) ??
    filteredLeads[0] ?? null;
  const selectedLeadIsClient = selectedLead !== null && realProspects.some((prospect) =>
    prospect.name.trim().toLocaleLowerCase() === selectedLead.name.trim().toLocaleLowerCase() &&
    prospect.city.trim().toLocaleLowerCase() === selectedLead.city.trim().toLocaleLowerCase(),
  );

  async function createProspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProspectSaving(true);
    setProspectActionError("");
    setProspectFeedback("");
    const form = event.currentTarget;
    const values = new FormData(form);
    const payload = {
      name: String(values.get("name") ?? "").trim(),
      category: String(values.get("category") ?? "").trim(),
      city: String(values.get("city") ?? "").trim(),
      email: String(values.get("email") ?? "").trim(),
      phone: String(values.get("phone") ?? "").trim(),
      website_url: String(values.get("website_url") ?? "").trim(),
    };
    try {
      const created = await requestJson("/api/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!isProspect(created)) {
        throw new Error("The prospects API returned an invalid new record.");
      }
      setProspects((current) => [created, ...current.filter((item) => item.id !== created.id)]);
      setSelectedProspectId(created.id);
      setProspectSearch("");
      setProspectStatusFilter("all");
      setProspectFormOpen(false);
      setProspectFeedback(`${created.name} was saved to the local workspace.`);
      form.reset();
    } catch (error) {
      setProspectActionError(error instanceof Error ? error.message : "Could not save prospect.");
    } finally {
      setProspectSaving(false);
    }
  }

  async function saveLeadAsClient(lead: Lead) {
    setLeadActionError("");
    setLeadFeedback("");
    const normalize = (value: string) => value.trim().toLocaleLowerCase();
    const existing = prospects.find((prospect) =>
      !prospect.isDemo && normalize(prospect.name) === normalize(lead.name) &&
      normalize(prospect.city) === normalize(lead.city),
    );
    if (existing) {
      setLeadFeedback(`${lead.name} is already in Clients.`);
      return;
    }
    setProspectSaving(true);
    try {
      const created = await requestJson("/api/prospects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: lead.name,
          category: lead.category.replace(/_/g, " "),
          city: lead.city,
          phone: lead.phone,
          email: lead.email,
          website_url: lead.website,
        }),
      });
      if (!isProspect(created)) {
        throw new Error("The prospects API returned an invalid new record.");
      }
      setProspects((current) => [created, ...current]);
      setProspectActivityRevision((revision) => revision + 1);
      setLeadFeedback(`${created.name} was saved as a client.`);
    } catch (error) {
      setLeadActionError(error instanceof Error ? error.message : "Could not save this lead as a client.");
    } finally {
      setProspectSaving(false);
    }
  }

  async function updateProspectStatus(id: number, status: ProspectStatus) {
    setUpdatingProspectId(id);
    setProspectActionError("");
    setProspectFeedback("");
    try {
      const updated = await requestJson(`/api/prospects/${id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!isProspect(updated)) {
        throw new Error("The prospects API returned an invalid updated record.");
      }
      setProspects((current) => current.map((item) => item.id === id ? updated : item));
      setProspectActivityRevision((revision) => revision + 1);
      setProspectFeedback(`${updated.name} status saved as ${PROSPECT_STATUS_LABELS[updated.status]}.`);
    } catch (error) {
      setProspectActionError(error instanceof Error ? error.message : "Could not update prospect status.");
      void refreshProspects();
    } finally {
      setUpdatingProspectId(null);
    }
  }

  function exportProspects(format: "csv" | "json") {
    if (format === "json") {
      downloadRecords(
        `ai-khan-prospects-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(filteredProspects, null, 2),
        "application/json;charset=utf-8",
      );
      return;
    }
    const columns: Array<[keyof Prospect, string]> = [
      ["name", "Business"], ["category", "Category"], ["city", "City"],
      ["email", "Email"], ["phone", "Phone"], ["website", "Website"],
      ["score", "Score"], ["status", "Status"],
      ["createdAt", "Created at"], ["updatedAt", "Updated at"],
    ];
    const rows = [
      columns.map(([, label]) => csvCell(label)).join(","),
      ...filteredProspects.map((prospect) =>
        columns.map(([key]) => csvCell(prospect[key])).join(","),
      ),
    ];
    downloadRecords(
      `ai-khan-prospects-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${rows.join("\r\n")}`,
      "text/csv;charset=utf-8",
    );
  }

  function exportLeads(format: "csv" | "json") {
    if (format === "json") {
      downloadRecords(
        `ai-khan-leads-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(filteredLeads, null, 2),
        "application/json;charset=utf-8",
      );
      return;
    }
    const columns: Array<[keyof Lead, string]> = [
      ["name", "Business"], ["category", "Category"], ["city", "City"],
      ["email", "Email"], ["all_emails", "Other emails"],
      ["phone", "Phone"], ["website", "Website"], ["address", "Address"],
      ["source", "Source"], ["date", "Discovered"], ["score", "Score"],
      ["status", "Status"], ["sent_at", "Sent at"],
    ];
    const rows = [
      columns.map(([, label]) => csvCell(label)).join(","),
      ...filteredLeads.map((lead) =>
        columns.map(([key]) =>
          csvCell(key === "all_emails" ? lead.all_emails.join("; ") : lead[key]),
        ).join(","),
      ),
    ];
    downloadRecords(
      `ai-khan-leads-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${rows.join("\r\n")}`,
      "text/csv;charset=utf-8",
    );
  }

  async function optOutLead(lead: Lead) {
    if (!lead.email || lead.status === "opted-out") return;
    if (!window.confirm(`Add ${lead.email} to the local opt-out list? This does not send an email.`)) {
      return;
    }
    setOptingOutEmail(lead.email);
    setLeadActionError("");
    setLeadFeedback("");
    try {
      const result = await requestJson("/api/local/optout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Desk": "1",
        },
        body: JSON.stringify({ email: lead.email }),
      });
      if (!isRecord(result) || result.ok !== true) {
        throw new Error("The local API did not confirm the opt-out.");
      }
      setLeadFeedback(`${lead.email} was added to the local opt-out list.`);
      await refreshLeads();
    } catch (error) {
      setLeadActionError(error instanceof Error ? error.message : "Could not save opt-out.");
    } finally {
      setOptingOutEmail("");
    }
  }

  const selectedDetail = (taskDetail?.id === selectedTaskId ? taskDetail : null) ??
    ({} as OfficeTask);
  const taskPitch = selectedDetail?.task === "pitch" &&
    isRecord(selectedDetail.result) &&
    typeof selectedDetail.result.name === "string" &&
    typeof selectedDetail.result.subject === "string" &&
    typeof selectedDetail.result.body === "string"
    ? {
        name: selectedDetail.result.name,
        subject: selectedDetail.result.subject,
        body: selectedDetail.result.body,
      }
    : { name: "", subject: "", body: "" };
  const connectionLabel = {
    connecting: "Connecting",
    connected: "Backend connected",
    reconnecting: "Reconnecting",
  }[connection];
  const workspaceSummary = summarizeWorkspace(leads, realProspects.length, tasks);
  const overviewStats = [
    { label: "Total leads", value: workspaceSummary.totalLeads, icon: Building2, points: activityByMonth.map((month) => month.leads) },
    { label: "With email", value: workspaceSummary.leadsWithEmail, icon: Mail, points: activityByMonth.map((month) => month.withEmail) },
    { label: "Good leads 75+", value: workspaceSummary.goodLeads, icon: CheckCircle2, points: activityByMonth.map((month) => month.goodLeads) },
    { label: "Ready to send", value: workspaceSummary.readyToSend, icon: Send, points: activityByMonth.map((month) => month.ready) },
  ];
  const scoreBuckets = distributeLeadScores(leads);
  const pageTitle = NAV_ITEMS.find((item) => item.id === activePage)?.label ?? "Dashboard";
  const ThemeIcon = resolvedTheme === "dark" ? Sun : Moon;
  const topLeadCategory = [...leadCategoryCounts].sort((left, right) => right[1] - left[1])[0];
  const bestLeadScore = leads.reduce<number | null>(
    (best, lead) => lead.score !== null && (best === null || lead.score > best) ? lead.score : best,
    null,
  );

  function applyOverviewFilter(label: string) {
    setLeadSearch("");
    setLeadCategoryFilter("all");
    setLeadEmailOnly(label === "With email");
    setLeadScoreMin(label === "Good leads 75+" ? 75 : 0);
    setLeadStatusFilter(label === "Ready to send" ? "ready" : "all");
    setActivePage("leads");
  }

  function toggleTheme() {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }

  function sparkline(points: number[]) {
    const max = Math.max(1, ...points);
    return points.map((point, index) => {
      const x = points.length > 1 ? (index / (points.length - 1)) * 100 : 50;
      const y = 28 - (point / max) * 24;
      return `${x},${y}`;
    }).join(" ");
  }

  return (
    <div className={styles.crmApp}>
      <header className={styles.crmHeader}>
        <Link className={styles.crmBrand} href="/" aria-label="AI Khan Lead Workspace">
          <Image src="/brand/logo.png" alt="" width={806} height={512} priority />
        </Link>
        <div className={styles.crmHeaderTitle}><strong>{pageTitle}</strong><small>AI Khan Command Center</small></div>
        <label className={styles.crmHeaderSearch}>
          <Search aria-hidden="true" />
          <span className={styles.srOnly}>Search leads</span>
          <input value={leadSearch} onChange={(event) => setLeadSearch(event.target.value)} onFocus={() => setActivePage("leads")} placeholder="Search leads..." />
        </label>
        <div className={styles.crmHeaderActions}>
          <span className={styles.crmConnection} role="status" aria-live="polite"><i className={connection === "connected" ? styles.crmOnline : styles.crmWaiting} />{connectionLabel}</span>
          <button className={styles.crmHeaderExport} type="button" onClick={() => exportLeads("csv")} disabled={leadsLoading || Boolean(leadsError)}><Download aria-hidden="true" /><span>Export</span></button>
          <button className={styles.crmIconButton} type="button" onClick={toggleTheme} aria-label={`Switch to ${resolvedTheme === "dark" ? "light" : "dark"} theme`} title="Toggle theme" disabled={!themeMounted}>
            <ThemeIcon aria-hidden="true" />
          </button>
          <button className={styles.crmIconButton} type="button" aria-label="Open workflows and task alerts" title="Task alerts" onClick={() => setActivePage("workflows")}>
            <Bell aria-hidden="true" />
            {tasks.some((task) => ["failed", "timed_out", "interrupted"].includes(task.status)) && <i className={styles.notificationDot} />}
          </button>
        </div>
      </header>

      <nav className={styles.topNav} aria-label="Main navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <button className={`${styles.topNavItem} ${activePage === item.id ? styles.topNavItemActive : ""}`} type="button" key={item.id} onClick={() => { setActivePage(item.id); setMobileInboxOpen(false); }} aria-current={activePage === item.id ? "page" : undefined}>
              {activePage === item.id && <motion.i className={styles.topNavIndicator} layoutId="crm-active-pill" transition={{ type: "spring", stiffness: 360, damping: 32 }} />}
              <Icon aria-hidden="true" /><span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <main className={styles.crmMain}>
        {backendError && <div className={styles.crmError} role="alert"><WifiOff aria-hidden="true" />{backendError}</div>}
        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            className={styles.crmPage}
            key={activePage}
            initial={reduceMotion ? false : { opacity: 0, y: 9 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
          >
            {activePage === "overview" && (
              <>
                <div className={styles.crmPageHeading}><div><p className={styles.crmEyebrow}>YOUR WORKSPACE</p><h1>Dashboard</h1><p>Real lead activity and task execution, in one place.</p></div><button className={styles.crmSecondaryButton} type="button" onClick={() => void refreshSnapshot()}><RefreshCw aria-hidden="true" />Refresh</button></div>
                <div className={styles.crmStatGrid}>
                  {overviewStats.map((stat, index) => {
                    const Icon = stat.icon;
                    return <motion.button className={styles.crmStatCard} type="button" key={stat.label} onClick={() => applyOverviewFilter(stat.label)} aria-label={`View leads: ${stat.label}`} initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: reduceMotion ? 0 : index * 0.045 }}><div><span>{stat.label}</span><Icon aria-hidden="true" /></div><strong>{leadsLoading || loading ? <span className={styles.crmSkeleton} role="status" aria-label="Loading metric" /> : <CountUp value={stat.value} />}</strong><svg className={styles.crmStatSparkline} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points={sparkline(stat.points)} /></svg></motion.button>;
                  })}
                </div>
                <section className={styles.crmCard} aria-labelledby="activity-chart-title">
                  <div className={styles.crmCardHeading}><div><h2 id="activity-chart-title">Leads and tasks over time</h2><p>Monthly activity from dated lead records and persisted task history</p></div></div>
                  {activityByMonth.every((month) => month.leads === 0 && month.tasks === 0) ? <p className={styles.crmEmpty}>No dated activity is available yet.</p> : <><div className={styles.crmActivityChart}>{activityByMonth.map((month) => { const max = Math.max(1, ...activityByMonth.flatMap((entry) => [entry.leads, entry.tasks])); return <div className={styles.crmActivityMonth} key={`${month.year}-${month.month}`}><div className={styles.crmActivityBars}><span className={styles.crmLeadBar} style={{ height: `${Math.max(3, month.leads / max * 100)}%` }} title={`${month.leads} leads in ${month.label} ${month.year}`} aria-label={`${month.leads} leads in ${month.label} ${month.year}`} /><span className={styles.crmTaskBar} style={{ height: `${Math.max(3, month.tasks / max * 100)}%` }} title={`${month.tasks} tasks in ${month.label} ${month.year}`} aria-label={`${month.tasks} tasks in ${month.label} ${month.year}`} /></div><small>{month.label}</small></div>; })}</div><div className={styles.crmChartLegend}><span><i className={styles.crmLeadBar} />Leads</span><span><i className={styles.crmTaskBar} />Tasks</span></div></>}
                </section>
                <div className={styles.crmSummaryRow} aria-label="Workspace summary">
                  <div><span>Top category</span><strong>{topLeadCategory ? `${topLeadCategory[0].replace(/_/g, " ")} · ${topLeadCategory[1]}` : "No lead data"}</strong></div>
                  <div><span>Best score</span><strong>{bestLeadScore ?? "No score data"}</strong></div>
                  <div><span>Last run</span><strong>{recentTasks[0] ? `${TASK_LABELS[recentTasks[0].task]} · ${formatDateTime(recentTasks[0].created_at)} · ${STATUS_LABELS[recentTasks[0].status]}` : "No task history"}</strong></div>
                </div>
                <div className={styles.crmOverviewGrid}>
                  <section className={styles.crmCard} aria-labelledby="overview-category-title">
                    <div className={styles.crmCardHeading}><div><h2 id="overview-category-title">Leads by category</h2><p>Current lead records</p></div><button className={styles.textButton} type="button" onClick={() => setActivePage("analytics")}>View analytics <ArrowUpRight aria-hidden="true" /></button></div>
                    {leadCategoryCounts.length === 0 ? <p className={styles.crmEmpty}>No lead data yet. Results will appear here after discovery.</p> : <div className={styles.crmBars}>{leadCategoryCounts.slice(0, 7).map(([category, count], index) => <div className={styles.crmBarRow} key={category}><span>{category.replace(/_/g, " ")}</span><div className={styles.crmBarTrack}><motion.i initial={{ width: reduceMotion ? `${(count / leads.length) * 100}%` : 0 }} animate={{ width: `${(count / leads.length) * 100}%` }} transition={{ duration: reduceMotion ? 0 : 0.65, delay: index * 0.05 }} /></div><strong>{count}</strong></div>)}</div>}
                  </section>
                  <section className={styles.crmCard} aria-labelledby="priority-tasks-title">
                    <div className={styles.crmCardHeading}><div><h2 id="priority-tasks-title">Task timeline</h2><p>Latest task status, refreshed from SSE</p></div><button className={styles.crmIconButton} type="button" aria-label="Open all workflows" onClick={() => setActivePage("workflows")}><ArrowUpRight aria-hidden="true" /></button></div>
                    {recentTasks.length === 0 ? <p className={styles.crmEmpty}>No task history yet.</p> : <div className={styles.crmPriorityList}>{recentTasks.slice(0, 5).map((task) => <button className={styles.crmPriorityRow} type="button" key={task.id} onClick={() => { chooseTask(task.id); setActivePage("workflows"); }}><span className={styles.crmTaskGlyph}>{stateIcon(task.status)}</span><span><strong>{TASK_LABELS[task.task]}</strong><small>{displayTaskName(task.task)} · {formatDateTime(task.created_at)}</small></span><span className={`${styles.crmStatus} ${styles[`crmStatus_${task.status}`]}`}>{STATUS_LABELS[task.status]}</span></button>)}</div>}
                  </section>
                </div>
                <section className={styles.crmKhanCard} aria-labelledby="khan-box-title">
                  <div className={styles.khanMark}><Sparkles aria-hidden="true" /></div>
                  <div className={styles.khanBoxContent}><p className={styles.crmEyebrow}>KHAN · AI OPERATIONS MANAGER</p><h2 id="khan-box-title">What should we work on?</h2><p>English or Roman Urdu. Commands are routed to the matching task runner.</p>
                    <form className={styles.khanPrompt} onSubmit={(event) => void submitEmployeeChat(event, "khan")}><label className={styles.srOnly} htmlFor="overview-khan-command">Khan se kaho</label><input id="overview-khan-command" value={chatDraft} onFocus={() => setSelectedStaffId("khan")} onChange={(event) => setChatDraft(event.target.value)} placeholder="Khan se kaho... e.g. Lahore ke clinics find karo" disabled={chatSubmitting || pendingChatTask !== null} /><button className={styles.crmPrimaryButton} type="submit" disabled={chatSubmitting || pendingChatTask !== null || !chatDraft.trim()}><Send aria-hidden="true" />{chatSubmitting ? "Queueing..." : "Send to Khan"}</button></form>
                    {pendingChatTask && <div className={styles.crmConfirmRow}><span>Zainab will run a dry-run only. No email will be sent.</span><button className={styles.crmPrimaryButton} type="button" onClick={confirmChatTask} disabled={chatSubmitting}>Confirm dry-run</button><button className={styles.crmSecondaryButton} type="button" onClick={cancelChatTask}>Cancel</button></div>}
                  </div>
                </section>
              </>
            )}

            {(activePage === "leads" || activePage === "prospects") && (
              <>
                <div className={styles.crmPageHeading}><div><p className={styles.crmEyebrow}>{activePage === "leads" ? "DISCOVERED RECORDS" : "SAVED WORKSPACE"}</p><h1>{activePage === "leads" ? "Leads" : "Clients"}</h1><p>{activePage === "leads" ? `${leads.length} real lead records` : `${realProspects.length} saved clients`}</p></div><div className={styles.crmActions}>{activePage === "prospects" && <button className={styles.crmSecondaryButton} type="button" onClick={() => setProspectFormOpen((open) => !open)} aria-expanded={prospectFormOpen}><Plus aria-hidden="true" />Add client</button>}<button className={styles.crmSecondaryButton} type="button" onClick={() => activePage === "leads" ? void refreshLeads() : void refreshProspects()}><RefreshCw aria-hidden="true" />Refresh</button><button className={styles.crmSecondaryButton} type="button" onClick={() => activePage === "leads" ? exportLeads("csv") : exportProspects("csv")}><Download aria-hidden="true" />Export CSV</button><button className={styles.crmSecondaryButton} type="button" onClick={() => activePage === "leads" ? exportLeads("json") : exportProspects("json")}><Download aria-hidden="true" />JSON</button></div></div>
                {activePage === "prospects" && prospectFormOpen && <form className={styles.crmCard} onSubmit={createProspect}><div className={styles.crmFormGrid}><label>Business<input name="name" required maxLength={120} /></label><label>Category<input name="category" required maxLength={80} /></label><label>City<input name="city" required maxLength={120} /></label><label>Email<input name="email" type="email" maxLength={254} /></label><label>Phone<input name="phone" maxLength={40} /></label><label>Website<input name="website_url" type="url" maxLength={2048} /></label></div><button className={styles.crmPrimaryButton} type="submit" disabled={prospectSaving}>{prospectSaving ? "Saving..." : "Save prospect"}</button></form>}
                {(activePage === "leads" ? leadsError || leadActionError : prospectError || prospectActionError) && <div className={styles.crmError} role="alert">{activePage === "leads" ? leadsError || leadActionError : prospectError || prospectActionError}</div>}
                {(activePage === "leads" ? leadFeedback : prospectFeedback) && <p className={styles.crmSuccess} role="status">{activePage === "leads" ? leadFeedback : prospectFeedback}</p>}
                <section className={styles.crmCard} aria-label={activePage === "leads" ? "Lead table" : "Prospect table"}>
                  <div className={styles.crmTableTools}>
                    <label className={styles.crmSearch}><Search aria-hidden="true" /><span className={styles.srOnly}>Search records</span><input value={activePage === "leads" ? leadSearch : prospectSearch} onChange={(event) => activePage === "leads" ? setLeadSearch(event.target.value) : setProspectSearch(event.target.value)} placeholder="Search name, category, city, email..." /></label>
                    {activePage === "leads" ? <>
                      <label className={styles.srOnly} htmlFor="crm-category-filter">Filter leads by category</label>
                      <select id="crm-category-filter" className={styles.crmSelect} value={leadCategoryFilter} onChange={(event) => setLeadCategoryFilter(event.target.value)}><option value="all">All categories</option>{leadCategoryCounts.map(([category]) => <option key={category} value={category}>{category.replace(/_/g, " ")}</option>)}</select>
                      <label className={styles.srOnly} htmlFor="crm-lead-status-filter">Filter leads by status</label>
                      <select id="crm-lead-status-filter" className={styles.crmSelect} value={leadStatusFilter} onChange={(event) => setLeadStatusFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(LEAD_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                      <label className={styles.srOnly} htmlFor="crm-lead-score-filter">Filter leads by minimum score</label>
                      <select id="crm-lead-score-filter" className={styles.crmSelect} value={leadScoreMin} onChange={(event) => setLeadScoreMin(Number(event.target.value))}><option value={0}>Any score</option><option value={50}>Score 50+</option><option value={75}>Score 75+</option></select>
                      <label className={styles.crmCheckFilter}><input type="checkbox" checked={leadEmailOnly} onChange={(event) => setLeadEmailOnly(event.target.checked)} />With email</label>
                    </> : <>
                      <label className={styles.srOnly} htmlFor="crm-prospect-category-filter">Filter prospects by category</label>
                      <select id="crm-prospect-category-filter" className={styles.crmSelect} value={prospectCategoryFilter} onChange={(event) => setProspectCategoryFilter(event.target.value)}><option value="all">All categories</option>{Array.from(new Set(realProspects.map((prospect) => prospect.category.trim().toLocaleLowerCase()))).sort().map((category) => <option key={category} value={category}>{category}</option>)}</select>
                      <label className={styles.srOnly} htmlFor="crm-prospect-status-filter">Filter prospects by status</label>
                      <select id="crm-prospect-status-filter" className={styles.crmSelect} value={prospectStatusFilter} onChange={(event) => setProspectStatusFilter(event.target.value)}><option value="all">All statuses</option>{Object.entries(PROSPECT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                    </>}
                  </div>
                  {activePage === "leads" ? <>
                    <p className={styles.crmRecordCount} aria-live="polite">Showing {filteredLeads.length} of {leads.length} leads</p>
                    {leadsLoading ? <p className={styles.crmEmpty}>Loading leads...</p> : filteredLeads.length === 0 ? <p className={styles.crmEmpty}>{leads.length ? "No leads match these filters." : "No lead data yet."}</p> : <div className={styles.crmTableWrap}><table className={styles.crmTable}><thead><tr><th>Business</th><th>Category</th><th>Location</th><th>Score</th><th>Priority</th><th>Website issue</th><th>Opportunity</th><th>Email</th><th>Status</th></tr></thead><tbody>{filteredLeads.map((lead) => <tr key={`${lead.name}:${lead.email}`}><td><button className={styles.crmRecordLink} type="button" onClick={() => { setSelectedLeadName(lead.name); setDetailDrawerOpen(true); }}>{lead.name}</button><small>{lead.website || "No website"}</small></td><td>{lead.category.replace(/_/g, " ")}</td><td>{lead.location || lead.city}</td><td><div className={styles.crmScore}><span>{lead.score ?? "—"}</span><i><b style={{ width: `${Math.min(100, Math.max(0, lead.score ?? 0))}%` }} /></i></div></td><td>{lead.priority_score}/100</td><td>{lead.issue}</td><td>{lead.service_opportunity}</td><td>{lead.email || "—"}</td><td><span className={`${styles.crmStatus} ${styles[`crmStatus_${lead.status.replace(/-/g, "_")}`]}`}>{LEAD_STATUS_LABELS[lead.status]}</span></td></tr>)}</tbody></table></div>}
                  </> : <>
                    <p className={styles.crmRecordCount} aria-live="polite">Showing {filteredProspects.length} of {realProspects.length} clients</p>
                    {prospectLoading ? <p className={styles.crmEmpty}>Loading clients...</p> : filteredProspects.length === 0 ? <p className={styles.crmEmpty}>{realProspects.length ? "No clients match these filters." : "No saved clients yet."}</p> : <div className={styles.crmTableWrap}><table className={styles.crmTable}><thead><tr><th>Business</th><th>Category</th><th>City</th><th>Score</th><th>Email</th><th>Status</th></tr></thead><tbody>{filteredProspects.map((prospect) => <tr key={prospect.id}><td><button className={styles.crmRecordLink} type="button" onClick={() => { setSelectedProspectId(prospect.id); setDetailDrawerOpen(true); }}>{prospect.name}</button><small>{prospect.website || prospect.phone || "No website or phone"}</small></td><td>{prospect.category}</td><td>{prospect.city}</td><td><div className={styles.crmScore}><span>{prospect.score}</span><i><b style={{ width: `${Math.min(100, Math.max(0, prospect.score))}%` }} /></i></div></td><td>{prospect.email || "—"}</td><td><span className={`${styles.crmStatus} ${styles[`crmStatus_${prospect.status.replace(/-/g, "_")}`]}`}>{PROSPECT_STATUS_LABELS[prospect.status]}</span></td></tr>)}</tbody></table></div>}
                  </>}
                </section>
              </>
            )}

            {activePage === "inbox" && chatStaff && (
              <section className={`${styles.inboxLayout} ${mobileInboxOpen ? styles.inboxMobileChat : ""}`} aria-label="Employee inbox">
                <aside className={styles.inboxListPanel} aria-label="All messages"><div className={styles.inboxHeading}><div><p className={styles.crmEyebrow}>TEAM CONVERSATIONS</p><h1>All messages</h1></div><span>{Object.values(employeeChats).reduce((total, items) => total + (items?.length ?? 0), 0)}</span></div>
                  <div className={styles.employeeList}>{[OFFICE_STAFF.find((staff) => staff.id === "khan")!, ...OFFICE_STAFF.filter((staff) => staff.task)].map((staff) => { const messages = employeeChats[staff.id] ?? []; const last = messages[messages.length - 1]; const lastRead = chatReadThrough[staff.id]; const unread = messages.filter((message) => message.role === "assistant" && (!lastRead || message.createdAt > lastRead)).length; return <button className={`${styles.employeeListItem} ${selectedStaffId === staff.id ? styles.employeeListItemActive : ""}`} type="button" key={staff.id} onClick={() => chooseStaff(staff.id)}><span className={styles.employeeAvatar}>{staff.name.slice(0, 1)}</span><span className={styles.employeeListCopy}><strong>{staff.name}</strong><small>{last?.content ?? staff.title}</small></span><span className={styles.employeeListMeta}>{unread > 0 && <i>{unread}</i>}<time>{last ? formatTime(last.createdAt) : ""}</time></span></button>; })}</div>
                </aside>
                <section className={styles.inboxChatPanel} aria-label={`${chatStaff.name} chat`}>
                  <header className={styles.inboxChatHeader}><button className={styles.inboxBack} type="button" onClick={() => setMobileInboxOpen(false)} aria-label="Back to all messages"><ArrowLeft aria-hidden="true" /></button><span className={styles.employeeAvatar}>{chatStaff.name.slice(0, 1)}</span><div><strong>{chatStaff.name}</strong><small>{chatStaff.id === "khan" ? "AI Operations Manager · routes tasks" : chatStaff.title}</small></div><span className={styles.crmConnection}><i className={connection === "connected" ? styles.crmOnline : styles.crmWaiting} />{connection === "connected" ? "Connected" : "Waiting"}</span></header>
                  {chatStorageError && <p className={styles.crmError} role="alert">{chatStorageError}</p>}
                  <div className={styles.inboxMessages} role="log" aria-label={`${chatStaff.name} conversation`} aria-live="polite" aria-relevant="additions text" tabIndex={0}>
                    {(employeeChats[chatStaff.id] ?? []).length === 0 ? <div className={styles.inboxEmpty}><span className={styles.khanMark}><Sparkles aria-hidden="true" /></span><strong>{chatStaff.id === "khan" ? "Start with Khan" : `Message ${chatStaff.name}`}</strong><p>{chatStaff.id === "khan" ? "Try: Lahore ke clinics find karo" : `Send a command for ${chatStaff.name}'s task role.`}</p></div> : (employeeChats[chatStaff.id] ?? []).map((message) => { const linkedTask = message.taskId ? tasks.find((task) => task.id === message.taskId) : null; const result = linkedTask?.result; const smartReply = linkedTask?.task === "pitch" && linkedTask.status === "completed" && typeof result?.subject === "string" && typeof result?.body === "string"; const pending = linkedTask && (linkedTask.status === "queued" || linkedTask.status === "assigned" || linkedTask.status === "running"); return <motion.article className={`${styles.inboxMessage} ${message.role === "user" ? styles.inboxUserMessage : styles.inboxAgentMessage}`} key={message.id} initial={reduceMotion ? false : { opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }}><span className={styles.inboxMessageAuthor}>{message.role === "user" ? "You" : chatStaff.name}{message.createdAt && <time>{formatTime(message.createdAt)}</time>}</span>{smartReply ? <div className={styles.smartReply}><div className={styles.smartReplyTitle}><Sparkles aria-hidden="true" /><strong>Smart Reply</strong><span>Real task result</span></div><p className={styles.smartReplySubject}>{String(result?.subject)}</p><p className={styles.smartReplyBody}>{String(result?.body)}</p><div className={styles.smartReplyActions}><button type="button" className={styles.crmSecondaryButton} onClick={() => setEditingPitchTaskId((current) => current === linkedTask.id ? null : linkedTask.id)}><Pencil aria-hidden="true" />{editingPitchTaskId === linkedTask.id ? "Close editor" : "Edit"}</button><button type="button" className={styles.crmSecondaryButton} onClick={() => void runWorkflowTask("pitch")}><RefreshCw aria-hidden="true" />Regenerate</button></div>{editingPitchTaskId === linkedTask.id && <PitchDraftEditor key={`inbox-pitch-${linkedTask.id}`} leadName={typeof result?.name === "string" ? result.name : linkedTask.lead_name || "Lead"} email="" initialSubject={String(result?.subject)} initialBody={String(result?.body)} sourceTaskId={linkedTask.id} revision={pitchDraftRevision} onSaved={() => setPitchDraftRevision((revision) => revision + 1)} />}</div> : <p>{message.content}</p>}{linkedTask && <span className={`${styles.crmStatus} ${styles[`crmStatus_${linkedTask.status}`]}`}>{TASK_LABELS[linkedTask.task]} · {STATUS_LABELS[linkedTask.status]}</span>}{pending && <div className={styles.typingIndicator} role="status"><i /><i /><i />{STATUS_LABELS[linkedTask.status]}...</div>}</motion.article>; })}
                  </div>
                  {chatStaff.task === "pitch" && latestTasksByType.get("pitch") && ["queued", "assigned", "running"].includes(latestTasksByType.get("pitch")!.status) && <div className={styles.smartReplySkeleton} role="status" aria-label="Sara is preparing a pitch draft"><span><Sparkles aria-hidden="true" />Smart Reply · Preparing from task data</span><i /><i /><i /></div>}
                  {pendingChatTask?.staffId === chatStaff.id && <div className={styles.inboxConfirm}><p>Zainab will only run the dry-run. No email will be sent.</p><button className={styles.crmPrimaryButton} type="button" onClick={confirmChatTask} disabled={chatSubmitting}>Confirm dry-run</button><button className={styles.crmSecondaryButton} type="button" onClick={cancelChatTask}>Cancel</button></div>}
                  {chatStaff.id === "zainab" && <p className={styles.inboxSafety}><ShieldCheck aria-hidden="true" />Dry-run only. No live-send path exists.</p>}
                  <form className={styles.inboxComposer} onSubmit={submitEmployeeChat}><label className={styles.srOnly} htmlFor="inbox-message">Message {chatStaff.name}</label><textarea id="inbox-message" value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={chatStaff.id === "khan" ? "Khan se kaho... / Ask Khan anything" : `Message ${chatStaff.name} in English or Roman Urdu`} rows={2} maxLength={1000} disabled={chatSubmitting || pendingChatTask !== null} /><button className={styles.crmPrimaryButton} type="submit" aria-label={`Send message to ${chatStaff.name}`} disabled={chatSubmitting || pendingChatTask !== null || !chatDraft.trim()}><Send aria-hidden="true" />Send</button></form>
                </section>
              </section>
            )}

            {activePage === "workflows" && <><div className={styles.crmPageHeading}><div><p className={styles.crmEyebrow}>LIVE TASK ENGINE · {connectionLabel.toUpperCase()}</p><h1>Workflows</h1><p>Run a real stage and follow its status from SSE.</p></div><span className={styles.crmConnection}><i className={connection === "connected" ? styles.crmOnline : styles.crmWaiting} />{connectionLabel}</span></div><section className={styles.crmCard} aria-label="Discovery area"><div className={styles.crmFormGrid}><label>City<input value={discoveryCity} onChange={(event) => setDiscoveryCity(event.target.value)} maxLength={120} /></label><label>Area<select className={styles.crmSelect} value={discoveryArea} onChange={(event) => setDiscoveryArea(event.target.value)}><option value="">Next unsearched Lahore area</option>{LAHORE_AREAS.map((area) => <option key={area} value={area}>{area}</option>)}</select></label><label>Category<select className={styles.crmSelect} value={discoveryCategory} onChange={(event) => setDiscoveryCategory(event.target.value)}><option value="">All categories</option>{CATEGORY_COMMANDS.map(({ category }) => <option key={category} value={category}>{category.replace(/_/g, " ")}</option>)}</select></label></div></section><section className={styles.workflowPipeline}>{EMPLOYEES.map((employee, index) => { const latest = latestTasksByType.get(employee.task); const active = latest && (latest.status === "queued" || latest.status === "assigned" || latest.status === "running"); return <article className={styles.pipelineStep} key={employee.task}><span className={styles.pipelineIndex}>{String(index + 1).padStart(2, "0")}</span><div className={styles.pipelineInfo}><strong>{TASK_LABELS[employee.task]}</strong><small>{employee.name} · {latest ? STATUS_LABELS[latest.status] : "No runs yet"}</small></div><span className={`${styles.crmStatus} ${styles[`crmStatus_${latest?.status ?? "idle"}`]}`}>{latest ? STATUS_LABELS[latest.status] : "Idle"}</span><button className={styles.crmPrimaryButton} type="button" onClick={() => void runWorkflowTask(employee.task)} disabled={Boolean(active)}>{employee.task === "send" ? "Dry-run" : "Run"}</button>{index < EMPLOYEES.length - 1 && <ArrowUpRight className={styles.pipelineArrow} aria-hidden="true" />}</article>; })}</section><p className={styles.workflowSafety}><ShieldCheck aria-hidden="true" />Zainab&apos;s sender remains dry-run only and requires confirmation.</p><section className={styles.crmCard}><div className={styles.crmCardHeading}><div><h2>Task history</h2><p>{tasks.length} recorded tasks</p></div></div>{recentTasks.length === 0 ? <p className={styles.crmEmpty}>No task history yet.</p> : <div className={styles.crmTaskHistory}>{recentTasks.slice(0, 25).map((task) => <button className={styles.crmHistoryRow} type="button" key={task.id} onClick={() => chooseTask(task.id)}><span><strong>{TASK_LABELS[task.task]}</strong><small>{formatDateTime(task.created_at)} · {task.id.slice(0, 8)}</small></span><span className={`${styles.crmStatus} ${styles[`crmStatus_${task.status}`]}`}>{STATUS_LABELS[task.status]}</span>{task.error && <small className={styles.crmTaskError}>{task.error}</small>}</button>)}</div>}</section></>}

            {activePage === "analytics" && <><div className={styles.crmPageHeading}><div><p className={styles.crmEyebrow}>REAL DATA ONLY</p><h1>Analytics</h1><p>Distribution from current lead records and persisted tasks.</p></div></div><div className={styles.crmAnalyticsGrid}><section className={styles.crmCard}><div className={styles.crmCardHeading}><div><h2>Leads by category</h2><p>{leads.length} total records</p></div></div>{leadCategoryCounts.length === 0 ? <p className={styles.crmEmpty}>No lead data available.</p> : <div className={styles.crmBars}>{leadCategoryCounts.map(([category, count], index) => <div className={styles.crmBarRow} key={category}><span>{category.replace(/_/g, " ")}</span><div className={styles.crmBarTrack}><motion.i initial={reduceMotion ? false : { width: 0 }} animate={{ width: `${leads.length ? (count / leads.length) * 100 : 0}%` }} transition={{ duration: reduceMotion ? 0 : 0.6, delay: index * 0.035 }} /></div><strong>{count}</strong></div>)}</div>}</section><section className={styles.crmCard}><div className={styles.crmCardHeading}><div><h2>Score distribution</h2><p>Leads with an available score</p></div></div>{!leads.some((lead) => lead.score !== null) ? <p className={styles.crmEmpty}>No score data available.</p> : <div className={styles.crmBars}>{scoreBuckets.map((bucket, index) => <div className={styles.crmBarRow} key={bucket.label}><span>{bucket.label}</span><div className={styles.crmBarTrack}><motion.i initial={reduceMotion ? false : { width: 0 }} animate={{ width: `${leads.filter((lead) => lead.score !== null).length ? bucket.count / leads.filter((lead) => lead.score !== null).length * 100 : 0}%` }} transition={{ duration: reduceMotion ? 0 : 0.6, delay: index * 0.06 }} /></div><strong>{bucket.count}</strong></div>)}</div>}</section></div><section className={styles.crmCard}><div className={styles.crmCardHeading}><div><h2>Task history</h2><p>Latest persisted runs</p></div></div>{recentTasks.length === 0 ? <p className={styles.crmEmpty}>No task history available.</p> : <div className={styles.crmTaskHistory}>{recentTasks.slice(0, 20).map((task) => <div className={styles.crmHistoryRow} key={task.id}><span><strong>{TASK_LABELS[task.task]}</strong><small>{formatDateTime(task.created_at)}</small></span><span className={`${styles.crmStatus} ${styles[`crmStatus_${task.status}`]}`}>{STATUS_LABELS[task.status]}</span></div>)}</div>}</section></>}

            {activePage === "settings" && <>
              <div className={styles.crmPageHeading}><div><p className={styles.crmEyebrow}>WORKSPACE PREFERENCES</p><h1>Settings</h1><p>Appearance, backend connectivity, and operating safeguards.</p></div></div>
              <section className={styles.crmCard}>
                <div className={styles.crmCardHeading}><div><h2>Appearance</h2><p>Theme follows your system on first visit and is saved in this browser.</p></div></div>
                <div className={styles.crmSettingRow}><div><strong>Color theme</strong><span>Current: {themeMounted ? resolvedTheme === "dark" ? "Dark" : "Light" : "Loading"}</span></div><button className={styles.crmSecondaryButton} type="button" onClick={toggleTheme} disabled={!themeMounted}><ThemeIcon aria-hidden="true" />Switch theme</button></div>
              </section>
              <section className={styles.crmCard}>
                <div className={styles.crmCardHeading}><div><h2>Backend status</h2><p>Task execution and live updates are served by the local backend.</p></div></div>
                <div className={styles.crmSettingRow}><div><strong>Local API</strong><span>{connectionLabel}</span></div><span className={styles.crmConnection}><i className={connection === "connected" ? styles.crmOnline : styles.crmWaiting} />{connectionLabel}</span></div>
                <div className={styles.crmSettingRow}><div><strong>External integrations</strong><span>No external integration is configured in this workspace.</span></div><span className={styles.crmStatus}>Not configured</span></div>
              </section>
              <section className={styles.crmCard}>
                <div className={styles.crmCardHeading}><div><h2>Safety</h2><p>Sending is dry-run only. No live-send path is available.</p></div></div>
                <p className={styles.workflowSafety}><ShieldCheck aria-hidden="true" />Zainab can only queue the existing dry-run task, with confirmation.</p>
              </section>
            </>}
          </motion.section>
        </AnimatePresence>
      </main>

      <nav className={styles.mobileBottomNav} aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => { const Icon = item.icon; return <button type="button" key={item.id} className={activePage === item.id ? styles.mobileTabActive : ""} onClick={() => { setActivePage(item.id); if (item.id === "inbox") setMobileInboxOpen(false); }} aria-current={activePage === item.id ? "page" : undefined}><Icon aria-hidden="true" /><span>{item.label}</span></button>; })}
      </nav>

      {detailDrawerOpen && (activePage === "leads" ? selectedLead : selectedProspect) && (
        <div className={styles.drawerBackdrop} role="presentation" onClick={() => setDetailDrawerOpen(false)}>
          <aside className={styles.detailDrawer} role="dialog" aria-modal="true" aria-label={activePage === "leads" ? `${selectedLead?.name} lead details` : `${selectedProspect?.name} client details`} onClick={(event) => event.stopPropagation()}>
            <div className={styles.drawerHeader}>
              <div><p className={styles.crmEyebrow}>{activePage === "leads" ? "LEAD DETAILS" : "CLIENT DETAILS"}</p><h2>{activePage === "leads" ? selectedLead?.name : selectedProspect?.name}</h2></div>
              <button type="button" className={styles.crmIconButton} aria-label="Close details" onClick={() => setDetailDrawerOpen(false)}><ChevronLeft aria-hidden="true" /></button>
            </div>
            {activePage === "leads" && selectedLead ? (
              <>
                <div className={styles.drawerDetails}>
                  <p><span>Category</span>{selectedLead.category.replace(/_/g, " ")}</p>
                  <p><span>Location</span>{selectedLead.location || selectedLead.city}</p>
                  <p><span>Email</span>{selectedLead.email || "Not found"} · {selectedLead.email_status.replace(/_/g, " ")}</p>
                  <p><span>Email source</span>{selectedLead.email_source_url || "Not found"}</p>
                  <p><span>Phone</span>{selectedLead.phone || "Not found"} · {selectedLead.phone_status.replace(/_/g, " ")}</p>
                  <p><span>Phone source</span>{selectedLead.phone_source_url || "Not found"}</p>
                  <p><span>Website</span>{selectedLead.website || "No website found"}</p>
                  <p><span>Website health</span>{selectedLead.website_status || "Not checked"}</p>
                  <p><span>Issue</span>{selectedLead.issue}</p>
                  <p><span>Service opportunity</span>{selectedLead.service_opportunity}</p>
                  <p><span>Priority</span>{selectedLead.priority_score}/100</p>
                  <p><span>Score</span>{selectedLead.score ?? "Not scored"}</p>
                  <p><span>Status</span>{LEAD_STATUS_LABELS[selectedLead.status]}</p>
                </div>
                <button className={styles.crmPrimaryButton} type="button" onClick={() => void saveLeadAsClient(selectedLead)} disabled={prospectSaving || selectedLeadIsClient}>{prospectSaving ? "Saving client..." : selectedLeadIsClient ? "Already a client" : "Save as client"}</button>
                <button className={styles.crmSecondaryButton} type="button" onClick={() => void optOutLead(selectedLead)} disabled={!selectedLead.email || selectedLead.status === "opted-out" || optingOutEmail === selectedLead.email}>{optingOutEmail === selectedLead.email ? "Saving opt-out..." : selectedLead.status === "opted-out" ? "Already opted out" : "Add email to opt-out list"}</button>
                <PitchDraftEditor key={`drawer-lead-${selectedLead.name}`} leadName={selectedLead.name} email={selectedLead.email} initialSubject="" initialBody="" revision={pitchDraftRevision} onSaved={() => setPitchDraftRevision((revision) => revision + 1)} />
              </>
            ) : selectedProspect ? (
              <>
                <div className={styles.drawerDetails}>
                  <p><span>Category</span>{selectedProspect.category}</p><p><span>City</span>{selectedProspect.city}</p><p><span>Email</span>{selectedProspect.email || "Not available"}</p><p><span>Phone</span>{selectedProspect.phone || "Not available"}</p><p><span>Website</span>{selectedProspect.website || "Not available"}</p><p><span>Score</span>{selectedProspect.score}</p>
                  <label><span>Status</span><select className={styles.crmSelect} value={selectedProspect.status} disabled={updatingProspectId === selectedProspect.id} onChange={(event) => { if (isProspectStatus(event.target.value)) void updateProspectStatus(selectedProspect.id, event.target.value); }}>{Object.entries(PROSPECT_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                </div>
                <section className={styles.crmClientHistory} aria-label="Client history">
                  <h3>History</h3>
                  {prospectActivityLoading ? <p className={styles.crmEmpty}>Loading recorded activity...</p> : prospectActivityError ? <p className={styles.crmError} role="alert">{prospectActivityError}</p> : prospectActivities.length > 0 ? <ol>{prospectActivities.map((activity) => <li key={activity.id}><strong>{prospectActivityLabel(activity)}</strong><time dateTime={activity.createdAt}>{formatDateTime(activity.createdAt)}</time></li>)}</ol> : <p className={styles.crmEmpty}>No client history has been recorded yet.</p>}
                </section>
                <PitchDraftEditor key={`drawer-prospect-${selectedProspect.name}`} leadName={selectedProspect.name} email={selectedProspect.email} initialSubject="" initialBody="" revision={pitchDraftRevision} onSaved={() => setPitchDraftRevision((revision) => revision + 1)} />
              </>
            ) : null}
          </aside>
        </div>
      )}

      {false && (
        <>
      <header className={styles.topbar}>
        <div className={styles.topbarSearch}>
          <Search aria-hidden="true" />
          <label className={styles.srOnly} htmlFor="workspace-search">Search leads</label>
          <input
            id="workspace-search"
            value={leadSearch}
            onChange={(event) => setLeadSearch(event.target.value)}
            onFocus={() => setActivePage("leads")}
            placeholder="Search leads, prospects..."
          />
          <kbd>⌘ K</kbd>
        </div>
        <div className={styles.topbarRight}>
          <span className={styles.connectionBadge} role="status" aria-live="polite">
            <span className={connection === "connected" ? styles.onlineDot : styles.waitingDot} />
            {connectionLabel}
          </span>
          <button
            className={styles.notificationButton}
            type="button"
            aria-label="Open task notifications"
            title="Task notifications"
            onClick={() => setActivePage("workflows")}
          >
            <Bell aria-hidden="true" />
            {tasks.some((task) => task.status === "failed") && <span aria-label="Failed tasks" />}
          </button>
        </div>
      </header>

      <div className={styles.dashboardShell}>
        <aside className={styles.sidebar} aria-label="Primary navigation">
          <Link className={styles.sidebarBrand} href="/" aria-label="AI Khan Lead Workspace">
            <span className={styles.sidebarBrandMark}>AK</span>
            <span><strong>AI KHAN</strong><small>LEAD WORKSPACE</small></span>
          </Link>
          <nav>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`${styles.navItem} ${activePage === item.id ? styles.navItemActive : ""}`}
                  onClick={() => setActivePage(item.id)}
                  aria-current={activePage === item.id ? "page" : undefined}
                >
                  <Icon aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        <div className={styles.mainColumn}>
          <div className={styles.content}>
            {activePage === "overview" && (
              <>
                <section className={styles.overviewHero} aria-labelledby="overview-page-title">
                  <div>
                    <p className={styles.eyebrow}>AI KHAN · LEAD WORKSPACE</p>
                    <h1 id="overview-page-title">Good morning, welcome back</h1>
                    <p>Here is the latest from your leads and task engine.</p>
                  </div>
                  <button
                    className={styles.refreshButton}
                    type="button"
                    onClick={() => void refreshSnapshot()}
                    aria-label="Refresh task history"
                  >
                    <RefreshCw aria-hidden="true" /> Refresh
                  </button>
                </section>
                {backendError && (
                  <div className={styles.errorBanner} role="alert">
                    <WifiOff aria-hidden="true" />
                    <div><strong>Office backend unavailable</strong><p>{backendError}</p></div>
                  </div>
                )}

                <section className={styles.statGrid} aria-label="Live workspace totals">
                  {overviewStats.map((stat) => {
                    const Icon = stat.icon;
                    return (
                      <article className={styles.statCard} key={stat.label}>
                        <div><span>{stat.label}</span><Icon aria-hidden="true" /></div>
                        <strong>{stat.value}</strong>
                      </article>
                    );
                  })}
                </section>

        <section className={styles.teamSection} aria-hidden="true" style={{ display: "none" }} aria-labelledby="team-title">
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.kicker}>THE OFFICE</p>
              <h2 id="team-title">A team at work <span>8 people · live task status</span></h2>
            </div>
            <div className={styles.teamLegend}><span /> Connected to task history</div>
          </div>
          {azharPosePlaceholder && (
            <p className={styles.referenceNotice}>
              Azhar is temporarily shown with an Ali pose until all five owner-provided Azhar poses are processed.
            </p>
          )}
          <aside className={styles.staffDetail} aria-live="polite" aria-label={`${displayedStaff.name} details`}>
            <div className={styles.staffDetailHeading}>
              <div>
                <p className={styles.kicker}>EMPLOYEE PROFILE</p>
                <h3>{displayedStaff.name}</h3>
                <p>{displayedStaff.title}</p>
              </div>
              <span className={`${styles.statusPill} ${
                displayedStaffStatusTask
                  ? STATUS_CLASSES[displayedStaffStatusTask!.status]
                  : styles.statusIdle
              }`}>
                {displayedStaffStatus}
              </span>
            </div>
            <div className={styles.staffDetailBody}>
              <div className={styles.staffResponsibilities}>
                <span className={styles.kicker}>RESPONSIBILITIES</span>
                <p>{displayedStaff.responsibilities}</p>
                {displayedStaff.id === "zainab" && (
                  <p className={styles.staffSafetyNote}><ShieldCheck aria-hidden="true" /> Sender is dry-run only. No live-send path is available.</p>
                )}
              </div>
              <div className={styles.staffHistory}>
                <span className={styles.kicker}>REAL TASK HISTORY</span>
                {displayedStaffHistory.length === 0 ? (
                  <p className={styles.staffHistoryEmpty}>No recorded tasks for this employee yet.</p>
                ) : (
                  <ul>
                    {displayedStaffHistory.map((task) => (
                      <li key={task.id}>
                        <button
                          type="button"
                          className={styles.staffHistoryButton}
                          onClick={() => chooseTask(task.id)}
                        >
                          <span>
                            <strong>{TASK_LABELS[task.task]}</strong>
                            <small>{task.lead_name || formatDateTime(task.created_at)}</small>
                          </span>
                          <span className={`${styles.statusPill} ${STATUS_CLASSES[task.status]}`}>
                            {STATUS_LABELS[task.status]}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </aside>
          {chatStaff && (
            <section className={styles.employeeChat} aria-labelledby="employee-chat-title">
              <div className={styles.employeeChatHeading}>
                <div>
                  <p className={styles.kicker}>PRIVATE EMPLOYEE CHAT</p>
                  <h3 id="employee-chat-title">
                    {chatStaff.id === "khan" ? "Khan · General chat" : `${chatStaff.name} · ${chatStaff.title}`}
                  </h3>
                </div>
                <span className={styles.chatPersistence}>Saved in this browser</span>
              </div>
              {chatStorageError && <p className={styles.chatError} role="alert">{chatStorageError}</p>}
              <div
                className={styles.employeeChatHistory}
                role="log"
                aria-label={`${chatStaff.name} conversation`}
                aria-live="polite"
                aria-relevant="additions text"
                tabIndex={0}
              >
                {activeChatMessages.length === 0 ? (
                  <p className={styles.employeeChatEmpty}>
                    {chatStaff.id === "khan"
                      ? "Khan routes clear commands to the right employee."
                      : `Send a task for ${chatStaff.name}'s role to begin.`}
                  </p>
                ) : activeChatMessages.map((message) => {
                  const linkedTask = message.taskId
                    ? tasks.find((task) => task.id === message.taskId)
                    : null;
                  return (
                    <article
                      className={`${styles.chatMessage} ${
                        message.role === "user" ? styles.chatMessageUser : styles.chatMessageAssistant
                      }`}
                      key={message.id}
                    >
                      <span className={styles.chatMessageRole}>
                        {message.role === "user" ? "Azhar" : chatStaff.name}
                      </span>
                      <p>{message.content}</p>
                      {linkedTask && (
                        <span
                          className={`${styles.statusPill} ${STATUS_CLASSES[linkedTask.status]}`}
                          aria-label={`Task status: ${STATUS_LABELS[linkedTask.status]}`}
                        >
                          {TASK_LABELS[linkedTask.task]} · {STATUS_LABELS[linkedTask.status]}
                        </span>
                      )}
                    </article>
                  );
                })}
              </div>
              {pendingChatTask?.staffId === chatStaff.id && (
                <div className={styles.chatConfirmation} role="group" aria-label="Confirm dry-run task">
                  <button
                    type="button"
                    className={styles.workspacePrimaryButton}
                    onClick={confirmChatTask}
                    disabled={chatSubmitting}
                  >
                    Confirm dry-run
                  </button>
                  <button
                    type="button"
                    className={styles.workspaceButton}
                    onClick={cancelChatTask}
                    disabled={chatSubmitting}
                  >
                    Cancel
                  </button>
                </div>
              )}
              {chatStaff.id === "zainab" && (
                <p className={styles.chatSafetyNote}>
                  Sender is dry-run only. Confirmation queues no live email.
                </p>
              )}
              <form className={styles.employeeChatForm} onSubmit={submitEmployeeChat}>
                <label className={styles.srOnly} htmlFor="employee-chat-message">
                  Message {chatStaff.name}
                </label>
                <textarea
                  id="employee-chat-message"
                  value={chatDraft}
                  onChange={(event) => setChatDraft(event.target.value)}
                  placeholder={chatStaff.id === "khan"
                    ? "e.g. Lahore ke clinics find karo"
                    : "Type a task for this employee"}
                  rows={2}
                  maxLength={1000}
                  disabled={chatSubmitting || pendingChatTask !== null}
                />
                <button
                  className={styles.chatSendButton}
                  type="submit"
                  disabled={chatSubmitting || pendingChatTask !== null || !chatDraft.trim()}
                  aria-label={`Send message to ${chatStaff.name}`}
                >
                  <Send aria-hidden="true" />
                  {chatSubmitting ? "Queueing…" : "Send"}
                </button>
              </form>
            </section>
          )}
        </section>

        <section className={styles.lowerGrid} aria-label="Task history and activity">
          <section className={styles.historyPanel} aria-labelledby="history-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.kicker}>PERSISTED IN SQLITE</p>
                <h2 id="history-title">Task history</h2>
              </div>
              <span className={styles.countBadge}>{tasks.length} recent</span>
            </div>
            {loading ? (
              <p className={styles.emptyState}>Loading task history…</p>
            ) : tasks.length === 0 ? (
              <p className={styles.emptyState}>No tasks yet. Submit one above to get started.</p>
            ) : (
              <div className={styles.historyList}>
                {tasks.slice(0, 12).map((task) => (
                  <button
                    className={`${styles.historyRow} ${selectedTaskId === task.id ? styles.historySelected : ""}`}
                    key={task.id}
                    type="button"
                    onClick={() => chooseTask(task.id)}
                    aria-pressed={selectedTaskId === task.id}
                  >
                    <span className={styles.historyIcon}>{stateIcon(task.status)}</span>
                    <span className={styles.historyName}>
                      <strong>{TASK_LABELS[task.task]}</strong>
                      <small>{displayTaskName(task.task)} · {formatTime(task.created_at)}</small>
                    </span>
                    <span className={`${styles.statusPill} ${STATUS_CLASSES[task.status]}`}>
                      {STATUS_LABELS[task.status]}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {selectedDetail?.error && (
              <div className={styles.taskError} role="alert">
                <strong>Task error</strong>
                <p>{selectedDetail.error}</p>
              </div>
            )}
            {selectedDetail?.result?.dry_run === true && (
              <p className={styles.resultNote}><ShieldCheck aria-hidden="true" /> Sender completed in dry-run mode.</p>
            )}
          </section>

          <section className={styles.activityPanel} aria-labelledby="activity-title">
            <div className={styles.sectionHeading}>
              <div>
                <p className={styles.kicker}>SERVER-SENT EVENTS</p>
                <h2 id="activity-title">Live activity</h2>
              </div>
              <span className={styles.eventIcon}><Activity aria-hidden="true" /></span>
            </div>
            {events.length === 0 ? (
              <p className={styles.emptyState}>
                {connection === "connected" ? "Waiting for task activity." : "Activity will appear when the backend connects."}
              </p>
            ) : (
              <ol className={styles.activityList} aria-live="polite" aria-relevant="additions">
                {events.slice(0, 12).map((event) => {
                  const relatedTask = tasks.find((task) => task.id === event.task_id);
                  return (
                    <li className={styles.activityItem} key={event.id}>
                      <span className={styles.activityDot} aria-hidden="true" />
                      <div className={styles.activityBody}>
                        <strong>{relatedTask ? displayTaskName(relatedTask.task) : "Office task"}</strong>
                        <p>{event.message}</p>
                        <small>{formatTime(event.created_at)} · {event.type}</small>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            <div className={styles.activityFooter}>
              <UsersRound aria-hidden="true" />
              <span>Activity is sourced from persisted task events.</span>
            </div>
          </section>
        </section>

              </>
            )}

            {activePage === "prospects" && (
        <section className={styles.workspaceSection} aria-labelledby="prospects-title">
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.kicker}>SQLITE WORKSPACE</p>
              <h2 id="prospects-title">Prospects <span>{prospects.length} records</span></h2>
            </div>
            <div className={styles.workspaceActions}>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => void refreshProspects()}
                disabled={prospectLoading}
              >
                <RefreshCw aria-hidden="true" /> Refresh
              </button>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => setProspectFormOpen((open) => !open)}
                aria-expanded={prospectFormOpen}
                aria-controls="prospect-create-form"
              >
                <Plus aria-hidden="true" /> Add prospect
              </button>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => exportProspects("csv")}
                disabled={prospectLoading || Boolean(prospectError)}
              >
                <Download aria-hidden="true" /> CSV
              </button>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => exportProspects("json")}
                disabled={prospectLoading || Boolean(prospectError)}
              >
                <Download aria-hidden="true" /> JSON
              </button>
            </div>
          </div>

          {prospectError && (
            <div className={styles.workspaceError} role="alert">
              <strong>Could not load prospects</strong><span>{prospectError}</span>
            </div>
          )}
          {prospectActionError && <p className={styles.workspaceError} role="alert">{prospectActionError}</p>}
          {prospectFeedback && <p className={styles.workspaceFeedback} role="status">{prospectFeedback}</p>}

          {prospectFormOpen && (
            <form
              className={styles.createForm}
              id="prospect-create-form"
              onSubmit={createProspect}
            >
              <div className={styles.formHeading}>
                <div><strong>Add a prospect</strong><span>Saved to the local SQLite workspace.</span></div>
                <button
                  className={styles.workspaceButton}
                  type="button"
                  onClick={() => setProspectFormOpen(false)}
                  disabled={prospectSaving}
                >
                  Cancel
                </button>
              </div>
              <div className={styles.formFields}>
                <label className={styles.workspaceField}>
                  Business name
                  <input name="name" required maxLength={120} autoComplete="organization" />
                </label>
                <label className={styles.workspaceField}>
                  Category
                  <input name="category" required maxLength={80} />
                </label>
                <label className={styles.workspaceField}>
                  City
                  <input name="city" required maxLength={120} autoComplete="address-level2" />
                </label>
                <label className={styles.workspaceField}>
                  Email <span>Optional</span>
                  <input name="email" type="email" maxLength={254} autoComplete="email" />
                </label>
                <label className={styles.workspaceField}>
                  Phone <span>Optional</span>
                  <input name="phone" maxLength={40} autoComplete="tel" />
                </label>
                <label className={styles.workspaceField}>
                  Website URL <span>Optional</span>
                  <input name="website_url" type="url" maxLength={2048} placeholder="https://" />
                </label>
              </div>
              <button className={styles.workspacePrimaryButton} type="submit" disabled={prospectSaving}>
                {prospectSaving ? "Saving…" : "Save prospect"}
              </button>
            </form>
          )}

          <div className={styles.workspaceGrid}>
            <section className={styles.recordPanel} aria-label="Saved prospects">
              <div className={styles.recordControls}>
                <label className={styles.searchField}>
                  <Search aria-hidden="true" />
                  <span className={styles.srOnly}>Search prospects</span>
                  <input
                    value={prospectSearch}
                    onChange={(event) => setProspectSearch(event.target.value)}
                    placeholder="Search name, category, city, email…"
                  />
                </label>
                <label className={styles.srOnly} htmlFor="prospect-status-filter">Filter prospects by status</label>
                <select
                  className={styles.recordFilter}
                  id="prospect-status-filter"
                  value={prospectStatusFilter}
                  onChange={(event) => setProspectStatusFilter(event.target.value)}
                >
                  <option value="all">All statuses</option>
                  {Object.entries(PROSPECT_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <p className={styles.recordCount} aria-live="polite">
                Showing {filteredProspects.length} of {prospects.length} prospects
              </p>
              {prospectLoading ? (
                <p className={styles.emptyState}>Loading prospects…</p>
              ) : filteredProspects.length === 0 ? (
                <p className={styles.emptyState}>
                  {prospects.length ? "No prospects match these filters." : "No prospects are available."}
                </p>
              ) : (
                <div className={styles.recordList}>
                  {filteredProspects.map((prospect) => (
                    <article
                      className={`${styles.recordRow} ${
                        selectedProspect?.id === prospect.id ? styles.recordRowSelected : ""
                      }`}
                      key={prospect.id}
                    >
                      <button
                        className={styles.recordChoice}
                        type="button"
                        onClick={() => setSelectedProspectId(prospect.id)}
                        aria-pressed={selectedProspect?.id === prospect.id}
                      >
                        <span className={styles.recordIdentity}>
                          <Building2 aria-hidden="true" />
                          <span>
                            <strong>{prospect.name}</strong>
                            <span>{prospect.category} · {prospect.city}</span>
                          </span>
                        </span>
                        <span className={styles.recordSubline}>
                          {prospect.email || prospect.phone || "No contact details"} · score {prospect.score}
                        </span>
                      </button>
                      <label className={styles.srOnly} htmlFor={`prospect-status-${prospect.id}`}>
                        Status for {prospect.name}
                      </label>
                      <select
                        className={`${styles.recordStatusSelect} ${styles[`prospectStatus_${prospect.status.replace("-", "_")}`]}`}
                        id={`prospect-status-${prospect.id}`}
                        value={prospect.status}
                        disabled={updatingProspectId === prospect.id}
                        onChange={(event) => {
                          if (isProspectStatus(event.target.value)) {
                            void updateProspectStatus(prospect.id, event.target.value);
                          }
                        }}
                      >
                        {Object.entries(PROSPECT_STATUS_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <aside className={styles.detailPanel} aria-label="Selected prospect details">
              {!selectedProspect ? (
                <p className={styles.emptyState}>Choose a prospect to view its details.</p>
              ) : (
                <>
                  <div className={styles.detailHeading}>
                    <span className={styles.detailAvatar}><Building2 aria-hidden="true" /></span>
                    <div>
                      <p className={styles.kicker}>PROSPECT DETAILS</p>
                      <h3>{selectedProspect.name}</h3>
                      <span>{selectedProspect.category} · {selectedProspect.city}</span>
                    </div>
                  </div>
                  <dl className={styles.detailList}>
                    <div><dt><Mail aria-hidden="true" /> Email</dt><dd>{selectedProspect.email || "Not provided"}</dd></div>
                    <div><dt><Phone aria-hidden="true" /> Phone</dt><dd>{selectedProspect.phone || "Not provided"}</dd></div>
                    <div>
                      <dt><Globe aria-hidden="true" /> Website</dt>
                      <dd>{selectedProspect.website || (
                        selectedProspect.hasWebsite === null ? "Unknown — not verified" : "Not provided"
                      )}</dd>
                    </div>
                    <div><dt><MapPin aria-hidden="true" /> City</dt><dd>{selectedProspect.city}</dd></div>
                    <div><dt>Lead score</dt><dd>{selectedProspect.score} · local value</dd></div>
                    <div><dt>Status</dt><dd>{PROSPECT_STATUS_LABELS[selectedProspect.status]}</dd></div>
                  </dl>
                  <div className={styles.recordActivity}>
                    <h4>Record activity</h4>
                    {prospectActivityLoading ? (
                      <p className={styles.activityMessage}>Loading recorded activity…</p>
                    ) : prospectActivityError ? (
                      <p className={styles.workspaceError} role="alert">{prospectActivityError}</p>
                    ) : prospectActivities.length > 0 ? (
                      <ol>
                        {prospectActivities.map((activity) => (
                          <li key={activity.id}>
                            <span />
                            <div>
                              <strong>{prospectActivityLabel(activity)}</strong>
                              <time dateTime={activity.createdAt}>
                                {formatDateTime(activity.createdAt)}
                              </time>
                            </div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className={styles.activityMessage}>
                        No events have been recorded for this prospect yet. Older history was not backfilled.
                      </p>
                    )}
                  </div>
                </>
              )}
            </aside>
          </div>
        </section>
            )}

            {activePage === "leads" && (
        <section className={styles.workspaceSection} aria-labelledby="leads-title">
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.kicker}>SCRIPT LEAD FILES</p>
              <h2 id="leads-title">Lead records <span>{leads.length} records</span></h2>
            </div>
            <div className={styles.workspaceActions}>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => void refreshLeads()}
                disabled={leadsLoading}
              >
                <RefreshCw aria-hidden="true" /> Refresh
              </button>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => exportLeads("csv")}
                disabled={leadsLoading || Boolean(leadsError)}
              >
                <Download aria-hidden="true" /> CSV
              </button>
              <button
                className={styles.workspaceButton}
                type="button"
                onClick={() => exportLeads("json")}
                disabled={leadsLoading || Boolean(leadsError)}
              >
                <Download aria-hidden="true" /> JSON
              </button>
            </div>
          </div>
          <p className={styles.workspaceDescription}>
            These records come from the existing lead-generation files, separate from saved SQLite prospects.
          </p>
          {leadsError && (
            <div className={styles.workspaceError} role="alert">
              <strong>Could not load leads</strong><span>{leadsError}</span>
            </div>
          )}
          {leadActionError && <p className={styles.workspaceError} role="alert">{leadActionError}</p>}
          {leadFeedback && <p className={styles.workspaceFeedback} role="status">{leadFeedback}</p>}
          <div className={styles.workspaceGrid}>
            <section className={styles.recordPanel} aria-label="Script lead records">
              <div className={styles.recordControls}>
                <label className={styles.searchField}>
                  <Search aria-hidden="true" />
                  <span className={styles.srOnly}>Search leads</span>
                  <input
                    value={leadSearch}
                    onChange={(event) => setLeadSearch(event.target.value)}
                    placeholder="Search business, email, phone…"
                  />
                </label>
                <label className={styles.srOnly} htmlFor="lead-status-filter">Filter leads by status</label>
                <select
                  className={styles.recordFilter}
                  id="lead-status-filter"
                  value={leadStatusFilter}
                  onChange={(event) => setLeadStatusFilter(event.target.value)}
                >
                  <option value="all">All statuses</option>
                  {Object.entries(LEAD_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
                <label className={styles.srOnly} htmlFor="lead-category-filter">Filter leads by category</label>
                <select
                  className={styles.recordFilter}
                  id="lead-category-filter"
                  value={leadCategoryFilter}
                  onChange={(event) => setLeadCategoryFilter(event.target.value)}
                >
                  <option value="all">All categories</option>
                  {leadCategoryCounts.map(([category]) => (
                    <option key={category} value={category}>
                      {category.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              {leadCategoryCounts.length > 0 && (
                <div className={styles.categoryCounts} aria-label="Lead counts per category">
                  {leadCategoryCounts.map(([category, count]) => (
                    <span className={styles.categoryCount} key={category}>
                      <strong>{category.replace(/_/g, " ")}</strong> {count}
                    </span>
                  ))}
                </div>
              )}
              <p className={styles.recordCount} aria-live="polite">
                Showing {filteredLeads.length} of {leads.length} leads
              </p>
              {leadsLoading ? (
                <p className={styles.emptyState}>Loading lead records…</p>
              ) : filteredLeads.length === 0 ? (
                <p className={styles.emptyState}>
                  {leads.length ? "No leads match these filters." : "No script leads are available."}
                </p>
              ) : (
                <div className={styles.recordList}>
                  <div className={styles.recordListHeader} aria-hidden="true">
                    <span>Business</span><span>Category</span><span>Status</span>
                  </div>
                  {filteredLeads.map((lead) => (
                    <article
                      className={`${styles.recordRow} ${
                        selectedLead?.name === lead.name ? styles.recordRowSelected : ""
                      }`}
                      key={`${lead.name}:${lead.email}`}
                    >
                      <button
                        className={styles.recordChoice}
                        type="button"
                        onClick={() => setSelectedLeadName(lead.name)}
                        aria-pressed={selectedLead?.name === lead.name}
                      >
                        <span className={styles.recordIdentity}>
                          <Building2 aria-hidden="true" />
                          <span>
                            <strong>{lead.name}</strong>
                            <span>{lead.email || "No email found"}</span>
                          </span>
                        </span>
                        <span className={styles.recordSubline}>
                          {lead.phone || lead.website || "No phone or website"} · score {lead.score ?? "—"}
                        </span>
                      </button>
                      <span className={styles.recordCategory}>{lead.category.replace(/_/g, " ")}</span>
                      <span className={`${styles.leadStatus} ${styles[`leadStatus_${lead.status.replace("-", "_")}`]}`}>
                        {LEAD_STATUS_LABELS[lead.status]}
                      </span>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <aside className={styles.detailPanel} aria-label="Selected lead details">
              {!selectedLead ? (
                <p className={styles.emptyState}>Choose a lead to view its details.</p>
              ) : (
                <>
                  <div className={styles.detailHeading}>
                    <span className={styles.detailAvatar}><Building2 aria-hidden="true" /></span>
                    <div>
                      <p className={styles.kicker}>LEAD DETAILS</p>
                      <h3>{selectedLead.name}</h3>
                      <span className={`${styles.leadStatus} ${styles[`leadStatus_${selectedLead.status.replace("-", "_")}`]}`}>
                        {LEAD_STATUS_LABELS[selectedLead.status]}
                      </span>
                    </div>
                  </div>
                  <dl className={styles.detailList}>
                    <div><dt>Category</dt><dd>{selectedLead.category.replace(/_/g, " ")}</dd></div>
                    <div><dt>City</dt><dd>{selectedLead.city}</dd></div>
                    <div><dt>Source</dt><dd>{selectedLead.source || "Not recorded"}</dd></div>
                    <div><dt>Discovered</dt><dd>{selectedLead.date || "Not recorded"}</dd></div>
                    <div><dt><Mail aria-hidden="true" /> Email</dt><dd>{selectedLead.email || "Not found"}</dd></div>
                    {selectedLead.all_emails.filter((email) => email !== selectedLead.email).length > 0 && (
                      <div>
                        <dt>Other emails</dt>
                        <dd>{selectedLead.all_emails.filter((email) => email !== selectedLead.email).join(", ")}</dd>
                      </div>
                    )}
                    <div><dt><Phone aria-hidden="true" /> Phone</dt><dd>{selectedLead.phone || "Not provided"}</dd></div>
                    <div><dt><Globe aria-hidden="true" /> Website</dt><dd>{selectedLead.website || "Not provided"}</dd></div>
                    <div><dt><MapPin aria-hidden="true" /> Address</dt><dd>{selectedLead.address || "Not provided"}</dd></div>
                    <div><dt>Lead score</dt><dd>{selectedLead.score ?? "Not scored"}</dd></div>
                    <div><dt>Sent record</dt><dd>{selectedLead.sent_at ? formatDateTime(selectedLead.sent_at) : "No sent timestamp"}</dd></div>
                  </dl>
                  <div className={styles.leadSafety}>
                    <ShieldCheck aria-hidden="true" />
                    <p>Opt-out updates the local suppression list only. This dashboard never sends email.</p>
                  </div>
                  <button
                    className={styles.optOutButton}
                    type="button"
                    onClick={() => void optOutLead(selectedLead)}
                    disabled={
                      !selectedLead.email ||
                      selectedLead.status === "opted-out" ||
                      optingOutEmail === selectedLead.email
                    }
                  >
                    {optingOutEmail === selectedLead.email
                      ? "Saving opt-out…"
                      : selectedLead.status === "opted-out"
                        ? "Already opted out"
                        : "Add email to opt-out list"}
                  </button>
                  <PitchDraftEditor
                    key={`lead-${selectedLead.name}`}
                    leadName={selectedLead.name}
                    email={selectedLead.email}
                    initialSubject=""
                    initialBody=""
                    revision={pitchDraftRevision}
                    onSaved={() => setPitchDraftRevision((revision) => revision + 1)}
                  />
                </>
              )}
            </aside>
          </div>
        </section>
            )}

            {activePage === "analytics" && (
              <>
                <section className={styles.pageHeadingCompact} aria-labelledby="analytics-title">
                  <div><p className={styles.eyebrow}>REAL WORKSPACE DATA</p><h1 id="analytics-title">Analytics</h1></div>
                </section>
                <div className={styles.analyticsGrid}>
                  <section className={styles.analyticsPanel} aria-labelledby="category-title">
                    <div className={styles.sectionHeading}><div><p className={styles.kicker}>LEAD FILES</p><h2 id="category-title">Leads by category</h2></div></div>
                    {leadCategoryCounts.length === 0 ? <p className={styles.emptyState}>No lead data available.</p> : leadCategoryCounts.map(([category, count]) => (
                      <div className={styles.analyticsBarRow} key={category}><span>{category.replace(/_/g, " ")}</span><div><i style={{ width: `${leads.length ? (count / leads.length) * 100 : 0}%` }} /></div><strong>{count}</strong></div>
                    ))}
                  </section>
                  <section className={styles.analyticsPanel} aria-labelledby="score-title">
                    <div className={styles.sectionHeading}><div><p className={styles.kicker}>LEAD QUALITY</p><h2 id="score-title">Score distribution</h2></div></div>
                    {!leads.some((lead) => lead.score !== null) ? <p className={styles.emptyState}>No score data available.</p> : scoreBuckets.map((bucket) => (
                      <div className={styles.analyticsBarRow} key={bucket.label}><span>{bucket.label}</span><div><i style={{ width: `${(bucket.count / leads.length) * 100}%` }} /></div><strong>{bucket.count}</strong></div>
                    ))}
                  </section>
                </div>
                <section className={styles.analyticsPanel} aria-labelledby="analytics-tasks-title">
                  <div className={styles.sectionHeading}><div><p className={styles.kicker}>SQLITE TASK ENGINE</p><h2 id="analytics-tasks-title">Task history</h2></div></div>
                  {tasks.length === 0 ? <p className={styles.emptyState}>No task history available.</p> : (
                    <div className={styles.historyList}>{recentTasks.slice(0, 12).map((task) => (
                      <button className={styles.historyRow} key={task.id} type="button" onClick={() => chooseTask(task.id)}>
                        <span className={styles.historyName}><strong>{TASK_LABELS[task.task]}</strong><small>{formatDateTime(task.created_at)}</small></span>
                        <span className={`${styles.statusPill} ${STATUS_CLASSES[task.status]}`}>{STATUS_LABELS[task.status]}</span>
                      </button>
                    ))}</div>
                  )}
                </section>
              </>
            )}

            {activePage === "workflows" && (
              <>
                <section className={styles.pageHeadingCompact} aria-labelledby="workflows-title">
                  <div><p className={styles.eyebrow}>TASK ENGINE · {connectionLabel.toUpperCase()}</p><h1 id="workflows-title">Workflows</h1></div>
                </section>
                <section className={styles.workflowPanel} aria-label="Lead generation workflow">
                  <div className={styles.workflowSteps}>
                    {EMPLOYEES.map((employee, index) => {
                      const latest = latestTasksByType.get(employee.task);
                      return (
                        <article className={styles.workflowStep} key={employee.task}>
                          <span className={styles.workflowNumber}>{String(index + 1).padStart(2, "0")}</span>
                          <div><strong>{TASK_LABELS[employee.task]}</strong><small>{employee.name} · {latest ? STATUS_LABELS[latest.status] : "No runs yet"}</small></div>
                          <button className={styles.workflowRunButton} type="button" onClick={() => void runWorkflowTask(employee.task)} disabled={Boolean(latest && (latest.status === "queued" || latest.status === "assigned" || latest.status === "running"))} aria-label={`Run ${TASK_LABELS[employee.task]} with ${employee.name}${employee.task === "send" ? " dry-run" : ""}`}>
                            {employee.task === "send" ? "Dry-run" : "Run"}
                          </button>
                        </article>
                      );
                    })}
                  </div>
                  <p className={styles.workflowNote}><ShieldCheck aria-hidden="true" /> Sender only runs the existing dry-run task. No live-send option is available.</p>
                </section>
                <section className={styles.lowerGrid} aria-label="Task history and activity">
                  <section className={styles.historyPanel} aria-labelledby="history-title">
                    <div className={styles.sectionHeading}><div><p className={styles.kicker}>SQLITE QUEUE</p><h2 id="history-title">Task history</h2></div><span className={styles.countBadge}>{tasks.length} recent</span></div>
                    {tasks.length === 0 ? <p className={styles.emptyState}>No tasks have been recorded.</p> : (
                      <div className={styles.historyList}>{tasks.slice(0, 30).map((task) => (
                        <button className={`${styles.historyRow} ${selectedTaskId === task.id ? styles.historySelected : ""}`} key={task.id} type="button" onClick={() => chooseTask(task.id)} aria-pressed={selectedTaskId === task.id}>
                          <span className={styles.historyIcon}>{stateIcon(task.status)}</span>
                          <span className={styles.historyName}><strong>{TASK_LABELS[task.task]}</strong><small>{displayTaskName(task.task)} · {formatTime(task.created_at)}</small></span>
                          <span className={`${styles.statusPill} ${STATUS_CLASSES[task.status]}`}>{STATUS_LABELS[task.status]}</span>
                        </button>
                      ))}</div>
                    )}
                  </section>
                  <section className={styles.activityPanel} aria-labelledby="activity-title">
                    <div className={styles.sectionHeading}><div><p className={styles.kicker}>SERVER-SENT EVENTS</p><h2 id="activity-title">Live activity</h2></div></div>
                    {events.length === 0 ? <p className={styles.emptyState}>{connection === "connected" ? "Waiting for task activity." : "Activity will appear when the backend connects."}</p> : (
                      <ol className={styles.activityList}>{events.slice(0, 20).map((event) => (
                        <li className={styles.activityItem} key={event.id}><span className={styles.activityDot} /><div className={styles.activityBody}><strong>{TASK_LABELS[(tasks.find((task) => task.id === event.task_id)?.task ?? "discover") as TaskType]}</strong><p>{event.message}</p><small>{formatTime(event.created_at)} · {event.type}</small></div></li>
                      ))}</ol>
                    )}
                  </section>
                </section>
        {selectedDetail && (
          <section className={styles.taskDetails} aria-labelledby="selected-task-details">
            <h2 className={styles.taskDetailsHeading} id="selected-task-details">
              Selected task details <span>#{selectedDetail.id.slice(0, 8)}</span>
            </h2>
            <dl>
              <div><dt>Started</dt><dd>{formatTime(selectedDetail.started_at)}</dd></div>
              <div><dt>Completed</dt><dd>{formatTime(selectedDetail.completed_at)}</dd></div>
              <div><dt>Exit code</dt><dd>{selectedDetail.exit_code ?? "—"}</dd></div>
              {selectedDetail.result?.dry_run === true && (
                <div><dt>Execution mode</dt><dd>Dry-run only</dd></div>
              )}
            </dl>
            {taskPitch && (
              <PitchDraftEditor
                key={`task-${selectedDetail.id}`}
                leadName={taskPitch.name}
                email=""
                initialSubject={taskPitch.subject}
                initialBody={taskPitch.body}
                sourceTaskId={selectedDetail.id}
                revision={pitchDraftRevision}
                onSaved={() => setPitchDraftRevision((revision) => revision + 1)}
              />
            )}
          </section>
        )}

              </>
            )}

            {activePage === "inbox" && (
              <section className={styles.chatPage} aria-label="Employee chat">
                <div className={styles.chatEmployeeTabs} role="tablist" aria-label="Chat participants">
                  {[OFFICE_STAFF.find((staff) => staff.id === "khan")!, ...OFFICE_STAFF.filter((staff) => staff.task)].map((staff) => (
                    <button key={staff.id} type="button" role="tab" aria-selected={selectedStaffId === staff.id} className={`${styles.chatEmployeeTab} ${selectedStaffId === staff.id ? styles.chatEmployeeTabActive : ""}`} onClick={() => chooseStaff(staff.id)}>
                      {staff.name}
                    </button>
                  ))}
                </div>
                {chatStaff && (
                  <section className={styles.employeeChat} aria-labelledby="chat-page-title">
                    <div className={styles.employeeChatHeading}><div><p className={styles.kicker}>{chatStaff.id === "khan" ? "GENERAL CHAT" : "PRIVATE EMPLOYEE CHAT"}</p><h3 id="chat-page-title">{chatStaff.name} · {chatStaff.title}</h3></div><span className={styles.chatPersistence}>Saved in this browser</span></div>
                    {chatStorageError && <p className={styles.chatError} role="alert">{chatStorageError}</p>}
                    <div className={styles.employeeChatHistory} role="log" aria-label={`${chatStaff.name} conversation`} aria-live="polite" tabIndex={0}>
                      {(employeeChats[chatStaff.id] ?? []).length === 0 ? <p className={styles.employeeChatEmpty}>{chatStaff.id === "khan" ? "Khan routes clear commands to the right employee." : `Send a task for ${chatStaff.name}'s role to begin.`}</p> : (employeeChats[chatStaff.id] ?? []).map((message) => {
                        const linkedTask = message.taskId ? tasks.find((task) => task.id === message.taskId) : null;
                        return <article className={`${styles.chatMessage} ${message.role === "user" ? styles.chatMessageUser : styles.chatMessageAssistant}`} key={message.id}><span className={styles.chatMessageRole}>{message.role === "user" ? "Azhar" : chatStaff.name}</span><p>{message.content}</p>{linkedTask && <span className={`${styles.statusPill} ${STATUS_CLASSES[linkedTask.status]}`}>{TASK_LABELS[linkedTask.task]} · {STATUS_LABELS[linkedTask.status]}</span>}</article>;
                      })}
                    </div>
                    {pendingChatTask?.staffId === chatStaff.id && <div className={styles.chatConfirmation} role="group" aria-label="Confirm dry-run task"><button type="button" className={styles.workspacePrimaryButton} onClick={confirmChatTask} disabled={chatSubmitting}>Confirm dry-run</button><button type="button" className={styles.workspaceButton} onClick={cancelChatTask} disabled={chatSubmitting}>Cancel</button></div>}
                    {chatStaff.id === "zainab" && <p className={styles.chatSafetyNote}>Sender is dry-run only. Confirmation queues no live email.</p>}
                    <form className={styles.employeeChatForm} onSubmit={submitEmployeeChat}><label className={styles.srOnly} htmlFor="employee-chat-page-message">Message {chatStaff.name}</label><textarea id="employee-chat-page-message" value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder={chatStaff.id === "khan" ? "e.g. Lahore ke clinics find karo" : "Type a task for this employee"} rows={3} maxLength={1000} disabled={chatSubmitting || pendingChatTask !== null} /><button className={styles.chatSendButton} type="submit" disabled={chatSubmitting || pendingChatTask !== null || !chatDraft.trim()}><Send aria-hidden="true" />{chatSubmitting ? "Queueing…" : "Send"}</button></form>
                  </section>
                )}
              </section>
            )}

        <footer className={styles.footer}>
          <span>AI Khan Lead Workspace</span>
          <span><ShieldCheck aria-hidden="true" /> Local backend · no public task access</span>
          <Link href="/">AI Khan Lead Workspace <ArrowUpRight aria-hidden="true" /></Link>
        </footer>
          </div>
        </div>
      </div>
        </>
      )}
    </div>
  );
}
