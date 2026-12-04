import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import {
  verifySignedGetRequest,
  verifyWebhookPayloadSignature,
} from "./lib/hmac";

const http = httpRouter();

const JSON_SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store, max-age=0",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: JSON_SECURITY_HEADERS,
  });
}

function getRequiredWebhookSecret(): string | null {
  const secret = process.env.N8N_WEBHOOK_SIGNING_SECRET?.trim();
  if (!secret || secret.length < 16) {
    return null;
  }
  return secret;
}

/**
 * Lightweight health check for deployment readiness probes (no sensitive info).
 */
http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => {
    return jsonResponse({ status: "ok", service: "lendloop-convex" }, 200);
  }),
});

/**
 * Authenticated GET endpoint for n8n Workflow 2 (Daily Overdue Reminders).
 * Requires HMAC-SHA256 signature over `GET\n/api/n8n/overdue-loans\n<timestamp>\n`.
 */
http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const rate = await ctx.runMutation(internal.n8n.checkHttpRateLimit, {
      bucketKey: "http:n8n:overdue-loans",
      maxRequests: 60,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }

    const secret = getRequiredWebhookSecret();
    if (!secret) {
      return jsonResponse({ error: "Automation integration unavailable" }, 503);
    }

    const verification = await verifySignedGetRequest({
      secret,
      pathname: "/api/n8n/overdue-loans",
      timestampHeader: request.headers.get("x-lendloop-timestamp"),
      signatureHeader: request.headers.get("x-lendloop-signature"),
    });

    if (!verification.valid) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const payload = await ctx.runQuery(internal.n8n.getOverdueLoansForN8n, {});
    return jsonResponse(payload, 200);
  }),
});

/**
 * HMAC-authenticated idempotent write-back endpoint for overdue reminder status.
 */
http.route({
  path: "/api/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rate = await ctx.runMutation(internal.n8n.checkHttpRateLimit, {
      bucketKey: "http:n8n:reminder-status",
      maxRequests: 120,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }

    const secret = getRequiredWebhookSecret();
    if (!secret) {
      return jsonResponse({ error: "Automation integration unavailable" }, 503);
    }

    const rawBody = await request.text();
    if (rawBody.length > 32_768) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    const verification = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: request.headers.get("x-lendloop-timestamp"),
      signatureHeader: request.headers.get("x-lendloop-signature"),
      rawBody,
    });

    if (!verification.valid) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const loanId = typeof parsed.loanId === "string" ? parsed.loanId.trim() : "";
    const idempotencyKey =
      typeof parsed.idempotencyKey === "string"
        ? parsed.idempotencyKey.trim()
        : request.headers.get("x-lendloop-idempotency-key")?.trim() ?? "";
    const status = parsed.status;

    if (
      !loanId ||
      !idempotencyKey ||
      idempotencyKey.length > 160 ||
      (status !== "sent" && status !== "delivered" && status !== "failed")
    ) {
      return jsonResponse({ error: "Invalid reminder status payload" }, 400);
    }

    const result = await ctx.runMutation(internal.n8n.recordReminderStatus, {
      loanId,
      idempotencyKey,
      status,
      channel: typeof parsed.channel === "string" ? parsed.channel : undefined,
      sentAt: typeof parsed.sentAt === "number" ? parsed.sentAt : undefined,
      n8nExecutionId:
        typeof parsed.executionId === "string" ? parsed.executionId : undefined,
      errorMessage:
        typeof parsed.errorMessage === "string"
          ? parsed.errorMessage
          : undefined,
    });

    if (!result.ok) {
      return jsonResponse({ error: result.error ?? "Bad request" }, 400);
    }

    return jsonResponse(
      {
        ok: true,
        duplicate: result.duplicate,
        eventId: result.eventId,
      },
      200
    );
  }),
});

/**
 * HMAC-authenticated idempotent acknowledgement when n8n finishes a request notification.
 */
http.route({
  path: "/api/n8n/automation-ack",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rate = await ctx.runMutation(internal.n8n.checkHttpRateLimit, {
      bucketKey: "http:n8n:automation-ack",
      maxRequests: 120,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }

    const secret = getRequiredWebhookSecret();
    if (!secret) {
      return jsonResponse({ error: "Automation integration unavailable" }, 503);
    }

    const rawBody = await request.text();
    if (rawBody.length > 16_384) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    const verification = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: request.headers.get("x-lendloop-timestamp"),
      signatureHeader: request.headers.get("x-lendloop-signature"),
      rawBody,
    });

    if (!verification.valid) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const idempotencyKey =
      typeof parsed.idempotencyKey === "string"
        ? parsed.idempotencyKey.trim()
        : request.headers.get("x-lendloop-idempotency-key")?.trim() ?? "";

    if (!idempotencyKey || idempotencyKey.length > 160) {
      return jsonResponse({ error: "Missing idempotencyKey" }, 400);
    }

    const result = await ctx.runMutation(internal.n8n.recordDeliveryAck, {
      idempotencyKey,
      loanId: typeof parsed.loanId === "string" ? parsed.loanId : undefined,
      channel: typeof parsed.channel === "string" ? parsed.channel : undefined,
      n8nExecutionId:
        typeof parsed.executionId === "string" ? parsed.executionId : undefined,
    });

    return jsonResponse(result, 200);
  }),
});

/**
 * HMAC-authenticated intake for n8n's centralized Error Workflow so failures are never silent.
 */
http.route({
  path: "/api/n8n/workflow-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rate = await ctx.runMutation(internal.n8n.checkHttpRateLimit, {
      bucketKey: "http:n8n:workflow-error",
      maxRequests: 60,
      windowMs: 60 * 1000,
    });
    if (!rate.allowed) {
      return jsonResponse({ error: "Rate limit exceeded" }, 429);
    }

    const secret = getRequiredWebhookSecret();
    if (!secret) {
      return jsonResponse({ error: "Automation integration unavailable" }, 503);
    }

    const rawBody = await request.text();
    if (rawBody.length > 32_768) {
      return jsonResponse({ error: "Payload too large" }, 413);
    }

    const verification = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: request.headers.get("x-lendloop-timestamp"),
      signatureHeader: request.headers.get("x-lendloop-signature"),
      rawBody,
    });

    if (!verification.valid) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    const idempotencyKey =
      typeof parsed.idempotencyKey === "string"
        ? parsed.idempotencyKey.trim()
        : "";
    const workflowName =
      typeof parsed.workflowName === "string"
        ? parsed.workflowName.trim()
        : "Unknown n8n workflow";
    const errorMessage =
      typeof parsed.errorMessage === "string"
        ? parsed.errorMessage.trim()
        : "Unhandled workflow failure";

    if (!idempotencyKey || idempotencyKey.length > 160) {
      return jsonResponse({ error: "Missing idempotencyKey" }, 400);
    }

    const result = await ctx.runMutation(internal.n8n.recordWorkflowError, {
      idempotencyKey,
      workflowName,
      failedNode:
        typeof parsed.failedNode === "string" ? parsed.failedNode : undefined,
      n8nExecutionId:
        typeof parsed.executionId === "string" ? parsed.executionId : undefined,
      errorMessage,
      loanId: typeof parsed.loanId === "string" ? parsed.loanId : undefined,
    });

    return jsonResponse(result, 200);
  }),
});

export default http;
