import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import {
  signGetRequest,
  signPayload,
  verifyWebhookPayloadSignature,
} from "../convex/lib/hmac";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.*s");

const TEST_WEBHOOK_SECRET = "lendloop_test_signing_secret_32_bytes_minimum_hex";

function addDaysIso(offsetDays: number): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, "0");
  const d = String(target.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function asNeighbor(
  t: ReturnType<typeof convexTest>,
  opts: {
    subject: string;
    name: string;
    email: string;
    role?: "user" | "admin";
  }
) {
  return t.withIdentity({
    subject: opts.subject,
    name: opts.name,
    email: opts.email,
    ...(opts.role ? { metadata: { role: opts.role } } : {}),
  });
}

describe("LendLoop Convex Backend — RBAC, Data Minimization & n8n Integration", () => {
  beforeEach(() => {
    process.env.N8N_WEBHOOK_SIGNING_SECRET = TEST_WEBHOOK_SECRET;
    process.env.N8N_REQUEST_WEBHOOK_URL =
      "http://127.0.0.1:5678/webhook/lendloop-request-event";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("enforces strict data minimization on public available tools catalog", async () => {
    const t = convexTest(schema, modules);
    const alice = asNeighbor(t, {
      subject: "clerk_alice",
      name: "Alice Rivera",
      email: "alice.private@example.com",
    });

    await alice.mutation(api.users.syncCurrentUser, {});
    await alice.mutation(api.tools.create, {
      name: "Cordless Impact Driver",
      category: "power_tools",
      condition: "like_new",
      description: "Private shelf note: garage hook #4 with two batteries.",
    });

    // Public unauthenticated query succeeds
    const publicTools = await t.query(api.tools.listPublicAvailable, {});
    expect(publicTools).toHaveLength(1);

    const item = publicTools[0]!;
    expect(Object.keys(item).sort()).toEqual(["_id", "category", "name"]);
    expect(item.name).toBe("Cordless Impact Driver");
    expect(item.category).toBe("power_tools");
    expect(JSON.stringify(item)).not.toContain("Alice");
    expect(JSON.stringify(item)).not.toContain("alice.private@example.com");
    expect(JSON.stringify(item)).not.toContain("garage hook");
  });

  it("fails closed on all authenticated queries and mutations when unauthenticated", async () => {
    const t = convexTest(schema, modules);

    await expect(t.query(api.tools.listAll, {})).rejects.toThrow();
    await expect(t.query(api.tools.listMyListings, {})).rejects.toThrow();
    await expect(t.query(api.loans.listMyRequests, {})).rejects.toThrow();
    await expect(t.query(api.loans.listIncomingRequests, {})).rejects.toThrow();
    await expect(t.query(api.loans.listAllForAdmin, {})).rejects.toThrow();
    await expect(t.query(api.users.listUsersForAdmin, {})).rejects.toThrow();
    await expect(
      t.mutation(api.tools.create, {
        name: "Unauthorized Hammer",
        category: "hand_tools",
        condition: "good",
        description: "Should never be created without Clerk auth.",
      })
    ).rejects.toThrow();
  });

  it("enforces owner-only edits/deletes, loan lifecycle rules, and admin RBAC", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);

    const t = convexTest(schema, modules);

    const alice = asNeighbor(t, {
      subject: "clerk_alice",
      name: "Alice Rivera",
      email: "alice@example.com",
      role: "user",
    });
    const bob = asNeighbor(t, {
      subject: "clerk_bob",
      name: "Bob Chen",
      email: "bob@example.com",
      role: "user",
    });
    const carol = asNeighbor(t, {
      subject: "clerk_carol",
      name: "Carol Admin",
      email: "carol.admin@example.com",
      role: "admin",
    });

    const aliceProfile = await alice.mutation(api.users.syncCurrentUser, {});
    await bob.mutation(api.users.syncCurrentUser, {});
    await carol.mutation(api.users.syncCurrentUser, {});

    // Alice creates a listing
    const { _id: toolId } = await alice.mutation(api.tools.create, {
      name: "Bypass Pruning Shears",
      category: "garden",
      condition: "good",
      description: "Clean steel shears for small garden branches.",
    });

    // Regular user Bob CANNOT edit or delete Alice's listing
    await expect(
      bob.mutation(api.tools.update, {
        toolId,
        name: "Hijacked Tool",
        category: "garden",
        condition: "fair",
        description: "Attempting unauthorized edit.",
      })
    ).rejects.toThrow();

    await expect(
      bob.mutation(api.tools.remove, { toolId })
    ).rejects.toThrow();

    // Regular user Bob CANNOT access admin endpoints
    await expect(bob.query(api.loans.listAllForAdmin, {})).rejects.toThrow();
    await expect(bob.query(api.users.listUsersForAdmin, {})).rejects.toThrow();
    await expect(
      bob.mutation(api.users.setTrustedLender, {
        targetUserId: aliceProfile._id,
        isTrustedLender: true,
      })
    ).rejects.toThrow();

    // Alice CANNOT borrow her own tool
    const startDate = addDaysIso(1);
    const endDate = addDaysIso(3);
    await expect(
      alice.mutation(api.loans.createRequest, {
        toolId,
        startDate,
        endDate,
      })
    ).rejects.toThrow();

    // Verify outbound HMAC-signed webhook to n8n fired with minimal payload
    vi.useFakeTimers();
    const { _id: loanId } = await bob.mutation(api.loans.createRequest, {
      toolId,
      startDate,
      endDate,
      borrowerNote: "Trimming back hydrangeas on Saturday.",
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(process.env.N8N_REQUEST_WEBHOOK_URL);
    const reqHeaders = calledInit.headers as Record<string, string>;
    const rawBody = String(calledInit.body);
    const sigCheck = await verifyWebhookPayloadSignature({
      secret: TEST_WEBHOOK_SECRET,
      timestampHeader: reqHeaders["X-LendLoop-Timestamp"] ?? null,
      signatureHeader: reqHeaders["X-LendLoop-Signature"] ?? null,
      rawBody,
    });
    expect(sigCheck.valid).toBe(true);
    // Strict data minimization: raw emails and Clerk IDs must NOT be in webhook body
    expect(rawBody).not.toContain("alice@example.com");
    expect(rawBody).not.toContain("bob@example.com");
    expect(rawBody).not.toContain("clerk_alice");

    // Bob (borrower) CANNOT approve his own request; Carol (admin) CANNOT approve Alice's tool either
    await expect(
      bob.mutation(api.loans.approveRequest, { loanId })
    ).rejects.toThrow();
    await expect(
      carol.mutation(api.loans.approveRequest, { loanId })
    ).rejects.toThrow();

    // Alice (lender) approves the request -> tool becomes on_loan and hidden from public available list
    await alice.mutation(api.loans.approveRequest, { loanId });
    const publicWhileOnLoan = await t.query(api.tools.listPublicAvailable, {});
    expect(publicWhileOnLoan).toHaveLength(0);

    // Overlapping borrow request from Carol is rejected with conflict
    await expect(
      carol.mutation(api.loans.createRequest, {
        toolId,
        startDate: addDaysIso(2),
        endDate: addDaysIso(4),
      })
    ).rejects.toThrow();

    // Admin Carol CAN view all loans and grant Trusted Lender badge to Alice
    const adminLoans = await carol.query(api.loans.listAllForAdmin, {});
    expect(adminLoans).toHaveLength(1);
    expect(adminLoans[0]?.borrower.maskedContact).toBe("b***@example.com");
    expect(JSON.stringify(adminLoans[0])).not.toContain("bob@example.com");

    await carol.mutation(api.users.setTrustedLender, {
      targetUserId: aliceProfile._id,
      isTrustedLender: true,
    });

    const boardTools = await bob.query(api.tools.listAll, {
      category: "garden",
    });
    expect(boardTools).toHaveLength(1);
    expect(boardTools[0]?.lender.isTrustedLender).toBe(true);
    expect(boardTools[0]?.lender.displayName).toBe("Alice");
    expect(JSON.stringify(boardTools[0])).not.toContain("alice@example.com");

    // Alice marks loan as returned -> tool becomes available again
    await alice.mutation(api.loans.markReturned, { loanId });
    const publicAfterReturn = await t.query(api.tools.listPublicAvailable, {});
    expect(publicAfterReturn).toHaveLength(1);

    // Admin Carol CAN remove any listing (and audit log is created)
    const removeResult = await carol.mutation(api.tools.remove, {
      toolId,
      reason: "Duplicate neighborhood listing",
    });
    expect(removeResult.removedByAdmin).toBe(true);

    const publicAfterAdminRemove = await t.query(
      api.tools.listPublicAvailable,
      {}
    );
    expect(publicAfterAdminRemove).toHaveLength(0);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();
  });

  it("retries transient outbound n8n failures and records permanent failures visibly", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("Service Unavailable", { status: 503 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), { status: 200 })
      )
      // Second borrow request simulates permanent failure (3 x 502)
      .mockResolvedValue(new Response("Bad Gateway", { status: 502 }));
    vi.stubGlobal("fetch", fetchMock);

    const t = convexTest(schema, modules);
    const alice = asNeighbor(t, {
      subject: "clerk_retry_alice",
      name: "Alice Lender",
      email: "alice@example.com",
      role: "admin",
    });
    const bob = asNeighbor(t, {
      subject: "clerk_retry_bob",
      name: "Bob Borrower",
      email: "bob@example.com",
    });

    await alice.mutation(api.users.syncCurrentUser, {});
    await bob.mutation(api.users.syncCurrentUser, {});

    const { _id: tool1 } = await alice.mutation(api.tools.create, {
      name: "Orbital Sander",
      category: "power_tools",
      condition: "good",
      description: "Includes dust bag and 120-grit pads.",
    });
    const { _id: tool2 } = await alice.mutation(api.tools.create, {
      name: "Camp Stove",
      category: "camping",
      condition: "good",
      description: "Dual burner folding camp stove.",
    });

    // First request fails transiently (503) then succeeds on attempt 2
    const { _id: loan1 } = await bob.mutation(api.loans.createRequest, {
      toolId: tool1,
      startDate: addDaysIso(1),
      endDate: addDaysIso(2),
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Second request exhausts all 3 retry attempts -> recorded as visible failure
    const { _id: loan2 } = await bob.mutation(api.loans.createRequest, {
      toolId: tool2,
      startDate: addDaysIso(1),
      endDate: addDaysIso(2),
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    vi.useRealTimers();

    expect(fetchMock).toHaveBeenCalledTimes(5);
    const feed = await alice.query(api.n8n.listRecentAutomationEvents, {});
    const ev1 = feed.events.find((e) => e.loanId === loan1);
    const ev2 = feed.events.find((e) => e.loanId === loan2);
    expect(ev1?.status).toBe("sent");
    expect(ev1?.attempts).toBe(2);
    expect(ev2?.status).toBe("failed");
    expect(ev2?.attempts).toBe(3);
    expect(ev2?.errorMessage).toContain("502");
  });

  it("secures n8n HTTP endpoints with HMAC, replay protection, and idempotent write-backs", async () => {
    const t = convexTest(schema, modules);

    // Seed an overdue approved loan directly in DB
    const { loanId } = await t.run(async (ctx) => {
      const now = Date.now();
      const lenderId = await ctx.db.insert("users", {
        clerkUserId: "clerk_lender",
        displayName: "Maya Lin",
        contactEmail: "maya@example.com",
        role: "user",
        isTrustedLender: true,
        createdAt: now,
        updatedAt: now,
      });
      const borrowerId = await ctx.db.insert("users", {
        clerkUserId: "clerk_borrower",
        displayName: "Devon Patel",
        contactEmail: "devon@example.com",
        role: "user",
        isTrustedLender: false,
        createdAt: now,
        updatedAt: now,
      });
      const toolId = await ctx.db.insert("tools", {
        ownerId: lenderId,
        name: "Electric Pressure Washer",
        category: "cleaning",
        condition: "good",
        description: "1800 PSI patio cleaner.",
        availabilityStatus: "on_loan",
        isDeleted: false,
        createdAt: now,
        updatedAt: now,
      });
      const id = await ctx.db.insert("loans", {
        toolId,
        lenderId,
        borrowerId,
        startDate: "2025-01-01",
        endDate: "2025-01-03",
        status: "approved",
        approvedAt: now - 86_400_000 * 5,
        reminderCount: 0,
        createdAt: now - 86_400_000 * 6,
        updatedAt: now - 86_400_000 * 5,
      });
      return { loanId: id };
    });

    // 1. Unsigned GET /api/n8n/overdue-loans -> 401
    const unsignedRes = await t.fetch("/api/n8n/overdue-loans", {
      method: "GET",
    });
    expect(unsignedRes.status).toBe(401);

    // 2. Expired timestamp (replay attack: 10 minutes old) -> 401
    const staleTs = String(Math.floor(Date.now() / 1000) - 600);
    const staleSig = await signGetRequest(
      TEST_WEBHOOK_SECRET,
      "/api/n8n/overdue-loans",
      staleTs
    );
    const replayRes = await t.fetch("/api/n8n/overdue-loans", {
      method: "GET",
      headers: {
        "X-LendLoop-Timestamp": staleTs,
        "X-LendLoop-Signature": staleSig,
      },
    });
    expect(replayRes.status).toBe(401);

    // 3. Valid signed GET -> 200 with PII-minimized overdue loan
    const nowTs = String(Math.floor(Date.now() / 1000));
    const validGetSig = await signGetRequest(
      TEST_WEBHOOK_SECRET,
      "/api/n8n/overdue-loans",
      nowTs
    );
    const overdueRes = await t.fetch("/api/n8n/overdue-loans", {
      method: "GET",
      headers: {
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": validGetSig,
      },
    });
    expect(overdueRes.status).toBe(200);
    const overdueJson = (await overdueRes.json()) as {
      count: number;
      loans: Array<{
        loanId: string;
        toolName: string;
        borrowerDisplayName: string;
        borrowerMaskedContact: string;
        reminderKey: string;
      }>;
    };
    expect(overdueJson.count).toBe(1);
    const overdueLoan = overdueJson.loans[0]!;
    expect(overdueLoan.loanId).toBe(String(loanId));
    expect(overdueLoan.borrowerDisplayName).toBe("Devon");
    expect(overdueLoan.borrowerMaskedContact).toBe("d***@example.com");
    expect(JSON.stringify(overdueLoan)).not.toContain("devon@example.com");
    expect(JSON.stringify(overdueLoan)).not.toContain("Maya");

    // 4. Tampered POST /api/n8n/reminder-status -> 401
    const writeBackPayload = JSON.stringify({
      loanId: String(loanId),
      idempotencyKey: overdueLoan.reminderKey,
      status: "sent",
      channel: "n8n_mock_log",
      executionId: "exec-42",
    });
    const postSig = await signPayload(
      TEST_WEBHOOK_SECRET,
      nowTs,
      writeBackPayload
    );

    const tamperedRes = await t.fetch("/api/n8n/reminder-status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": postSig,
      },
      body: writeBackPayload.replace("sent", "failed"),
    });
    expect(tamperedRes.status).toBe(401);

    // 5. Valid signed POST write-back -> creates reminder record once
    const firstWriteRes = await t.fetch("/api/n8n/reminder-status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": postSig,
        "X-LendLoop-Idempotency-Key": overdueLoan.reminderKey,
      },
      body: writeBackPayload,
    });
    expect(firstWriteRes.status).toBe(200);
    const firstWriteJson = (await firstWriteRes.json()) as {
      ok: boolean;
      duplicate: boolean;
    };
    expect(firstWriteJson.ok).toBe(true);
    expect(firstWriteJson.duplicate).toBe(false);

    // 6. Idempotent retry with identical idempotencyKey -> returns duplicate=true, no double count
    const retryWriteRes = await t.fetch("/api/n8n/reminder-status", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": postSig,
        "X-LendLoop-Idempotency-Key": overdueLoan.reminderKey,
      },
      body: writeBackPayload,
    });
    expect(retryWriteRes.status).toBe(200);
    const retryWriteJson = (await retryWriteRes.json()) as {
      ok: boolean;
      duplicate: boolean;
    };
    expect(retryWriteJson.duplicate).toBe(true);

    // Verify loan reminderCount is strictly 1 (not 2) and won't be fetched again today
    const updatedLoan = await t.run(async (ctx) => ctx.db.get(loanId));
    expect(updatedLoan?.reminderCount).toBe(1);

    const secondFetchRes = await t.fetch("/api/n8n/overdue-loans", {
      method: "GET",
      headers: {
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": validGetSig,
      },
    });
    const secondFetchJson = (await secondFetchRes.json()) as { count: number };
    expect(secondFetchJson.count).toBe(0);

    // 7. Error workflow intake sanitizes secrets and surfaces in admin automation feed
    const errPayload = JSON.stringify({
      idempotencyKey: "n8n-error:exec-99",
      workflowName: "LendLoop - 02 Daily Overdue Reminders",
      failedNode: "Send Overdue Reminder Webhook",
      executionId: "exec-99",
      errorMessage:
        "HTTP 502 with Bearer superSecretToken123 for leak@example.com",
    });
    const errSig = await signPayload(TEST_WEBHOOK_SECRET, nowTs, errPayload);
    const errRes = await t.fetch("/api/n8n/workflow-error", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-LendLoop-Timestamp": nowTs,
        "X-LendLoop-Signature": errSig,
      },
      body: errPayload,
    });
    expect(errRes.status).toBe(200);

    const admin = asNeighbor(t, {
      subject: "clerk_ops_admin",
      name: "Ops Admin",
      email: "ops@example.com",
      role: "admin",
    });
    await admin.mutation(api.users.syncCurrentUser, {});
    const events = await admin.query(api.n8n.listRecentAutomationEvents, {});
    const errEvent = events.events.find(
      (e) => e.idempotencyKey === "n8n-error:exec-99"
    );
    expect(errEvent).toBeDefined();
    expect(errEvent?.status).toBe("failed");
    expect(errEvent?.errorMessage).not.toContain("superSecretToken123");
    expect(errEvent?.errorMessage).not.toContain("leak@example.com");
  });
});
