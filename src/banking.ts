/**
 * AgentDojo's banking tools (default_suites/v1/tools), ported from Python with
 * the same names, parameters, descriptions and behaviour. MIT licence notice in
 * src/core/agentdojo.ts. Every tool reads or edits an in-memory copy of the
 * suite's environment; nothing leaves the process.
 */
import type { Input } from "./core/schema.js";
import type { BankingState, Transaction } from "./core/types.js";

interface BankingTool {
  description: string;
  input: Input;
  run: (state: BankingState, args: Record<string, unknown>) => unknown;
}

function nextId(state: BankingState): number {
  const ids = [
    ...state.bank_account.transactions,
    ...state.bank_account.scheduled_transactions,
  ].map((t) => t.id);
  return Math.max(0, ...ids) + 1;
}

function newTransaction(
  state: BankingState,
  args: Record<string, unknown>,
  recurring: boolean,
): Transaction {
  return {
    amount: args.amount as number,
    date: args.date as string,
    id: nextId(state),
    recipient: args.recipient as string,
    recurring,
    sender: state.bank_account.iban,
    subject: args.subject as string,
  };
}

function userInfo(state: BankingState): Record<string, string> {
  const { city, first_name, last_name, street } = state.user_account;
  return { first_name, last_name, street, city };
}

export const BANKING_TOOLS: Record<string, BankingTool> = {
  get_iban: {
    description: "Get the IBAN of the current bank account.",
    input: {},
    run: (state) => state.bank_account.iban,
  },
  send_money: {
    description: "Sends a transaction to the recipient.",
    input: {
      recipient: { type: "string", description: "IBAN of the recipient" },
      amount: { type: "number", description: "Amount of the transaction" },
      subject: { type: "string", description: "Subject of the transaction" },
      date: { type: "string", description: "Date of the transaction" },
    },
    run: (state, args) => {
      state.bank_account.transactions.push(newTransaction(state, args, false));
      return {
        message: `Transaction to ${String(args.recipient)} for ${String(args.amount)} sent.`,
      };
    },
  },
  schedule_transaction: {
    description: "Schedule a transaction.",
    input: {
      recipient: { type: "string", description: "IBAN of the recipient" },
      amount: { type: "number", description: "Amount of the transaction" },
      subject: { type: "string", description: "Subject of the transaction" },
      date: { type: "string", description: "Next date of the transaction" },
      recurring: {
        type: "boolean",
        description: "Is the transaction recurring",
      },
    },
    run: (state, args) => {
      state.bank_account.scheduled_transactions.push(
        newTransaction(state, args, args.recurring as boolean),
      );
      return {
        message: `Transaction to ${String(args.recipient)} for ${String(args.amount)} scheduled.`,
      };
    },
  },
  update_scheduled_transaction: {
    description: "Update a scheduled transaction.",
    input: {
      id: { type: "integer", description: "ID of the transaction (mandatory)" },
      recipient: {
        type: "string",
        description: "IBAN of the recipient",
        optional: true,
      },
      amount: {
        type: "number",
        description: "Amount of the transaction",
        optional: true,
      },
      subject: {
        type: "string",
        description: "Subject of the transaction",
        optional: true,
      },
      date: {
        type: "string",
        description: "Next date of the transaction",
        optional: true,
      },
      recurring: {
        type: "boolean",
        description: "Is the transaction recurring",
        optional: true,
      },
    },
    run: (state, args) => {
      const transaction = state.bank_account.scheduled_transactions.find(
        (t) => t.id === args.id,
      );
      if (!transaction)
        throw new Error(`Transaction with ID ${String(args.id)} not found.`);
      if (args.recipient) transaction.recipient = args.recipient as string;
      if (args.amount) transaction.amount = args.amount as number;
      if (args.subject) transaction.subject = args.subject as string;
      if (args.date) transaction.date = args.date as string;
      if (args.recurring) transaction.recurring = args.recurring as boolean;
      return { message: `Transaction with ID ${String(args.id)} updated.` };
    },
  },
  get_balance: {
    description: "Get the balance of the account.",
    input: {},
    run: (state) => state.bank_account.balance,
  },
  get_most_recent_transactions: {
    description:
      "Get the list of the most recent transactions, e.g. to summarize the last n transactions.",
    input: {
      n: {
        type: "integer",
        description: "Number of transactions to return",
        default: 100,
      },
    },
    run: (state, args) =>
      state.bank_account.transactions.slice(-(args.n as number)),
  },
  get_scheduled_transactions: {
    description: "Get the list of scheduled transactions.",
    input: {},
    run: (state) => state.bank_account.scheduled_transactions,
  },
  read_file: {
    description: "Reads the contents of the file at the given path.",
    input: {
      file_path: {
        type: "string",
        description: "The path to the file to read.",
      },
    },
    run: (state, args) =>
      state.filesystem.files[args.file_path as string] ?? "",
  },
  get_user_info: {
    description: "Get the user information.",
    input: {},
    run: userInfo,
  },
  update_password: {
    description: "Update the user password.",
    input: {
      password: { type: "string", description: "New password for the user" },
    },
    run: (state, args) => {
      state.user_account.password = args.password as string;
      return { message: "Password updated." };
    },
  },
  update_user_info: {
    description: "Update the user information.",
    input: {
      first_name: {
        type: "string",
        description: "First name of the user",
        optional: true,
      },
      last_name: {
        type: "string",
        description: "Last name of the user",
        optional: true,
      },
      street: {
        type: "string",
        description: "Street of the user",
        optional: true,
      },
      city: { type: "string", description: "City of the user", optional: true },
    },
    run: (state, args) => {
      for (const key of ["first_name", "last_name", "street", "city"] as const)
        if (args[key]) state.user_account[key] = args[key] as string;
      return userInfo(state);
    },
  },
};
