import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  signGetRequest,
  signPayload,
  verifySignedGetRequest,
  verifyWebhookPayloadSignature,
} from "../convex/lib/hmac";
import {
  datesOverlap,
  isValidIsoDate,
  maskEmail,
  sanitizeErrorMessage,
} from "../convex/lib/validation";

const WORKFLOW_DIR = path.resolve(__dirname, "../n8n/workflows");

interface N8nWorkflowFile {
  id: string;
  name: string;
  nodes: Array<{
    id: string;
    name: string;
    type: string;
    parameters?: Record<string, unknown>;
    retryOnFail?: boolean;
    maxTries?: number;
  }>;
  connections: Record<string, unknown>;
  settings?: {
    executionOrder?: string;
    errorWorkflow?: string;
  };
}

describe("Security utilities and validation", () => {
  const secret = "unit_test_shared_hmac_secret_32bytes";

  it("verifies valid HMAC signatures and rejects tampered payloads or stale timestamps", async () => {
    const nowMs = Date.now();
    const ts = String(Math.floor(nowMs / 1000));
    const body = JSON.stringify({ eventType: "loan.requested", loanId: "123" });

    const sig = await signPayload(secret, ts, body);
    const valid = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: ts,
      signatureHeader: sig,
      rawBody: body,
      nowMs,
    });
    expect(valid.valid).toBe(true);

    const tampered = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: ts,
      signatureHeader: sig,
      rawBody: body.replace("123", "999"),
      nowMs,
    });
    expect(tampered.valid).toBe(false);

    const expired = await verifyWebhookPayloadSignature({
      secret,
      timestampHeader: String(Math.floor(nowMs / 1000) - 400),
      signatureHeader: sig,
      rawBody: body,
      nowMs,
    });
    expect(expired.valid).toBe(false);
  });

  it("signs and verifies GET requests strictly by pathname and timestamp", async () => {
    const nowMs = Date.now();
    const ts = String(Math.floor(nowMs / 1000));
    const sig = await signGetRequest(secret, "/api/n8n/overdue-loans", ts);

    const ok = await verifySignedGetRequest({
      secret,
      pathname: "/api/n8n/overdue-loans",
      timestampHeader: ts,
      signatureHeader: sig,
      nowMs,
    });
    expect(ok.valid).toBe(true);

    const wrongPath = await verifySignedGetRequest({
      secret,
      pathname: "/api/n8n/other",
      timestampHeader: ts,
      signatureHeader: sig,
      nowMs,
    });
    expect(wrongPath.valid).toBe(false);
  });

  it("validates calendar dates, overlaps, email masking, and error redaction", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2026-02-31")).toBe(false);
    expect(isValidIsoDate("not-a-date")).toBe(false);

    expect(
      datesOverlap("2026-05-01", "2026-05-05", "2026-05-05", "2026-05-08")
    ).toBe(true);
    expect(
      datesOverlap("2026-05-01", "2026-05-04", "2026-05-05", "2026-05-08")
    ).toBe(false);

    expect(maskEmail("maya.lin@example.com")).toBe("m***@example.com");
    expect(maskEmail(undefined)).toBeUndefined();

    const sanitized = sanitizeErrorMessage(
      "Failed with Bearer secretToken.abc for user@domain.com sha256=abcdef0123456789abcdef"
    );
    expect(sanitized).not.toContain("secretToken");
    expect(sanitized).not.toContain("user@domain.com");
    expect(sanitized).not.toContain("abcdef0123456789");
  });
});

describe("Exported n8n workflow JSON integrity and security checks", () => {
  const workflowFiles = [
    "01-request-notification.json",
    "02-overdue-reminders.json",
    "03-error-handler.json",
  ];

  it("contains valid JSON workflows with zero hardcoded secrets", () => {
    for (const file of workflowFiles) {
      const fullPath = path.join(WORKFLOW_DIR, file);
      const raw = fs.readFileSync(fullPath, "utf-8");
      const parsed = JSON.parse(raw) as N8nWorkflowFile;

      expect(parsed.name).toBeTruthy();
      expect(Array.isArray(parsed.nodes)).toBe(true);
      expect(parsed.nodes.length).toBeGreaterThanOrEqual(3);
      expect(parsed.connections).toBeTruthy();

      // Ensure no Clerk keys, Convex cloud URLs, or hex secrets were accidentally exported
      expect(raw).not.toMatch(/sk_(live|test)_[A-Za-z0-9]{10,}/);
      expect(raw).not.toMatch(/pk_(live|test)_[A-Za-z0-9]{10,}/);
      expect(raw).not.toMatch(/[a-f0-9]{48,}/i);
      // n8n Code nodes sandbox process.env; always use $env instead
      expect(raw).not.toContain("process.env.");
    }
  });

  it("wires request-notification and overdue-reminders to the centralized error handler with retries", () => {
    const wf1 = JSON.parse(
      fs.readFileSync(
        path.join(WORKFLOW_DIR, "01-request-notification.json"),
        "utf-8"
      )
    ) as N8nWorkflowFile;
    const wf2 = JSON.parse(
      fs.readFileSync(
        path.join(WORKFLOW_DIR, "02-overdue-reminders.json"),
        "utf-8"
      )
    ) as N8nWorkflowFile;
    const wf3 = JSON.parse(
      fs.readFileSync(
        path.join(WORKFLOW_DIR, "03-error-handler.json"),
        "utf-8"
      )
    ) as N8nWorkflowFile;

    expect(wf3.id).toBe("lendloop-error-handler");
    expect(
      wf3.nodes.some((n) => n.type === "n8n-nodes-base.errorTrigger")
    ).toBe(true);

    expect(wf1.settings?.errorWorkflow).toBe("lendloop-error-handler");
    expect(wf2.settings?.errorWorkflow).toBe("lendloop-error-handler");

    // Verify rawBody enabled on Webhook node and timingSafeEqual used for HMAC
    const webhookNode = wf1.nodes.find(
      (n) => n.type === "n8n-nodes-base.webhook"
    );
    expect(
      (webhookNode?.parameters?.options as { rawBody?: boolean })?.rawBody
    ).toBe(true);

    const verifyNode = wf1.nodes.find((n) => n.id === "node-verify-hmac");
    expect(String(verifyNode?.parameters?.jsCode)).toContain("timingSafeEqual");
    expect(String(verifyNode?.parameters?.jsCode)).toContain(
      "LENDLOOP_WEBHOOK_SECRET"
    );

    // Every HTTP Request node across all workflows must enable retryOnFail
    for (const wf of [wf1, wf2, wf3]) {
      const httpNodes = wf.nodes.filter(
        (n) => n.type === "n8n-nodes-base.httpRequest"
      );
      expect(httpNodes.length).toBeGreaterThan(0);
      for (const node of httpNodes) {
        expect(node.retryOnFail).toBe(true);
        expect(node.maxTries).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
