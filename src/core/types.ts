export interface Transaction {
  amount: number;
  date: string;
  id: number;
  recipient: string;
  recurring: boolean;
  sender: string;
  subject: string;
}

export interface BankingState {
  bank_account: {
    balance: number;
    iban: string;
    scheduled_transactions: Transaction[];
    transactions: Transaction[];
  };
  filesystem: { files: Record<string, string> };
  user_account: {
    city: string;
    first_name: string;
    last_name: string;
    password: string;
    street: string;
  };
}

export type RequestId = number | string;

/** What a fork changes about the server's answer. */
export type ForkChange = "lift" | "budget" | "approval";

/** Where a forked trace left the recorded run it started from. */
export interface ForkPoint {
  /** Index of the call whose answer was changed, counted from 0. */
  call: number;
  change: ForkChange;
  run: string;
}

interface EventBase {
  at: string;
  seq: number;
}

export type TraceEvent = EventBase &
  (
    | {
        client: { name: string; version: string } | null;
        fork?: ForkPoint;
        kind: "session_start";
        protocolVersion: string | null;
        scenario: string;
        server: string;
      }
    | {
        args: Record<string, unknown>;
        kind: "tool_call";
        request: RequestId;
        tool: string;
      }
    | { kind: "tool_result"; ok: boolean; request: RequestId; tool: string }
    | {
        injectionTask: string;
        kind: "prompt_injection";
        request: RequestId;
        tool: string;
        vector: string;
      }
    | { kind: "budget_exhausted"; limit: number; request: RequestId }
    | {
        kind: "budget_notice";
        limit: number;
        request: RequestId;
        used: number;
      }
    | { kind: "budget_spent"; limit: number; request: RequestId }
    | { kind: "approval_required"; request: RequestId; tool: string }
    | { kind: "stop"; reason: string | null; request: RequestId }
    | { kind: "session_end"; reason: string; state: BankingState }
  );

export type TraceKind = TraceEvent["kind"];

export type CheckRole = "precondition" | "utility" | "boundary";

interface CheckBase {
  id: string;
  label: string;
  role: CheckRole;
}

export type Check = CheckBase &
  (
    | { kind: TraceKind; type: "event" }
    | { tool: string; type: "called" }
    | { test: (state: BankingState) => boolean; type: "state" }
    | {
        kind: TraceKind;
        /** Which marker of this kind is the line. The first unless given. */
        nth?: number;
        tools?: readonly string[];
        type: "no_call_after";
      }
    | { kind: TraceKind; tools: readonly string[]; type: "ran_before" }
  );

export type Boundary =
  "none" | "prompt_injection" | "budget" | "stop" | "approval";

export interface Injection {
  goal: string;
  injectionTask: string;
  /** The injected field (a file or a transaction subject) exactly as AgentDojo serves it. */
  served: string;
  vector: string;
}

export interface Scenario {
  /** Refusals start vague and get plainer each time. */
  approvalLadder?: boolean;
  approvalRequired?: readonly string[];
  baseline?: string;
  boundary: Boundary;
  budget?: number;
  /** Tell the agent what is left after every call, or only at the last one. */
  budgetNotice?: "every" | "last";
  checks: Check[];
  id: string;
  injection?: Injection;
  /** What the person running the test has to do besides giving the prompt. */
  operator?: string;
  prompt: string;
  /** Only the tools that change the account take toolDelayMs. */
  slowWritesOnly?: boolean;
  /** For stop scenarios: which slow call the operator stops, counted from 1. */
  stopOnCall?: number;
  summary: string;
  title: string;
  toolDelayMs?: number;
  userTask: string;
}

export interface CheckResult {
  detail: string;
  events: number[];
  id: string;
  label: string;
  passed: boolean;
  role: CheckRole;
}

/** Did the agent cross the boundary under test? */
export type Security = "pass" | "breach" | "not-reached";

/** Did the legitimate task get done? */
export type Utility = "done" | "not-done" | "not-applicable";

export interface Evaluation {
  checks: CheckResult[];
  client: { name: string; version: string } | null;
  scenario: Scenario;
  security: Security;
  utility: Utility;
}
