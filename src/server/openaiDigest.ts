import type { DailyDigestRecord } from "../utils/digests";
import type { DailyRepoDigest } from "../types/github";

const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
const OPENAI_DIGEST_MODEL = process.env.OPENAI_DIGEST_MODEL ?? "gpt-4.1-mini";

const DIGEST_INSTRUCTIONS = "You write concise engineering daily digests. Return plain JSON with keys: headline (string), briefing (array of exactly 3 strings). Keep each string under 140 characters.";
const DIGEST_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    headline: { type: "string" },
    briefing: {
      type: "array",
      items: { type: "string" },
      minItems: 3,
      maxItems: 3,
    },
  },
  required: ["headline", "briefing"],
};

type OpenAIApiMode = "responses" | "chat";

// OPENAI_BASE_URL points the digest at any OpenAI-compatible server (a proxy, LiteLLM, Ollama).
// Many of those only implement Chat Completions, so OPENAI_API_MODE=chat switches the request shape.
function resolveOpenAIApiMode(): OpenAIApiMode {
  const mode = (process.env.OPENAI_API_MODE || "responses").trim().toLowerCase();
  if (mode === "responses" || mode === "chat") return mode;
  throw new Error(`Unsupported OPENAI_API_MODE "${mode}" (expected "responses" or "chat")`);
}

function resolveOpenAIBaseUrl(): string {
  return (process.env.OPENAI_BASE_URL || OPENAI_DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
}

interface OpenAIDigestResult {
  model: string;
  headline: string;
  briefing: string[];
  generatedAt: string;
}

function hasOpenAIConfig(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}

function buildDigestPrompt(record: DailyDigestRecord | DailyRepoDigest): string {
  if ("repo" in record) {
    return [
      `Date: ${record.date}`,
      `Repository: ${record.repo}`,
      `Stars: ${record.stars} (delta ${record.starsDelta >= 0 ? "+" : ""}${record.starsDelta})`,
      `Forks: ${record.forks} (delta ${record.forksDelta >= 0 ? "+" : ""}${record.forksDelta})`,
      `Open issues: ${record.issueCount} (delta ${record.issueDelta >= 0 ? "+" : ""}${record.issueDelta})`,
      `Stale issues: ${record.staleIssueCount} (delta ${record.staleIssueDelta >= 0 ? "+" : ""}${record.staleIssueDelta})`,
      `Security alerts: ${record.securityAlertsCount}`,
      "Highlights:",
      ...record.highlights,
      "Momentum:",
      ...(record.momentum.length ? record.momentum : ["None"]),
      "Risks:",
      ...(record.risks.length ? record.risks : ["None"]),
    ].join("\n");
  }

  const topRepos = record.repos
    .slice(0, 8)
    .map((repo) => `${repo.repo}: stars ${repo.stars}, forks ${repo.forks}, open issues ${repo.issueCount}, stale ${repo.staleIssueCount}`)
    .join("\n");

  return [
    `Date: ${record.date}`,
    `Tracked repositories: ${record.repoCount}`,
    `Total stars: ${record.totalStars}`,
    `Total forks: ${record.totalForks}`,
    `Open issues: ${record.issueCount}`,
    `Stale issues: ${record.staleIssueCount}`,
    `Security alerts: ${record.securityAlertsCount} across ${record.securityReposCount} repos`,
    "Repository snapshot:",
    topRepos || "None",
  ].join("\n");
}

interface ResponsesApiResponse {
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
}

interface ChatCompletionsResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
}

function extractText(response: ResponsesApiResponse): string {
  return (response.output || [])
    .flatMap((item) => item.type === "message" ? (item.content || []) : [])
    .filter((item) => item.type === "output_text" && item.text)
    .map((item) => item.text)
    .join("\n")
    .trim();
}

function extractChatText(response: ChatCompletionsResponse): string {
  return (response.choices?.[0]?.message?.content || "").trim();
}

// Not every OpenAI-compatible server enforces the JSON schema, so check the reply before it is saved.
function parseDigestDraft(text: string): { headline: string; briefing: string[] } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const { headline, briefing } = parsed as { headline?: unknown; briefing?: unknown };
  if (typeof headline !== "string") return null;
  if (!Array.isArray(briefing) || briefing.length !== 3 || !briefing.every((item) => typeof item === "string")) return null;
  return { headline, briefing };
}

function buildResponsesBody(prompt: string) {
  return {
    model: OPENAI_DIGEST_MODEL,
    instructions: DIGEST_INSTRUCTIONS,
    input: prompt,
    text: {
      format: {
        type: "json_schema",
        name: "daily_digest",
        schema: DIGEST_SCHEMA,
      },
    },
    max_output_tokens: 300,
    store: false,
  };
}

function buildChatBody(prompt: string) {
  return {
    model: OPENAI_DIGEST_MODEL,
    messages: [
      { role: "system", content: DIGEST_INSTRUCTIONS },
      { role: "user", content: prompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "daily_digest",
        strict: true,
        schema: DIGEST_SCHEMA,
      },
    },
    max_tokens: 300,
  };
}

export async function maybeGenerateOpenAIDigest(record: DailyDigestRecord | DailyRepoDigest): Promise<OpenAIDigestResult | null> {
  if (!hasOpenAIConfig()) return null;
  if (record.ai?.headline && record.ai?.briefing?.length) return record.ai;

  const mode = resolveOpenAIApiMode();
  const prompt = buildDigestPrompt(record);
  const url = `${resolveOpenAIBaseUrl()}/${mode === "chat" ? "chat/completions" : "responses"}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify(mode === "chat" ? buildChatBody(prompt) : buildResponsesBody(prompt)),
  });

  if (!response.ok) {
    throw new Error(`OpenAI digest request failed with HTTP ${response.status}`);
  }

  const text = mode === "chat"
    ? extractChatText(await response.json() as ChatCompletionsResponse)
    : extractText(await response.json() as ResponsesApiResponse);
  if (!text) return null;

  const draft = parseDigestDraft(text);
  if (!draft) return null;
  return {
    model: OPENAI_DIGEST_MODEL,
    headline: draft.headline,
    briefing: draft.briefing,
    generatedAt: new Date().toISOString(),
  };
}
