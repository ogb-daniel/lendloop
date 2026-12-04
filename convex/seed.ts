import { internalMutation } from "./_generated/server";

/**
 * CLI-only seed helper for local development and evaluation:
 *   npx convex run seed:seedNeighborhoodDemo
 * Never exposed as a public client mutation.
 */
export const seedNeighborhoodDemo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existingTools = await ctx.db.query("tools").take(1);
    if (existingTools.length > 0) {
      return { skipped: true, reason: "Database already has tools." };
    }

    const now = Date.now();
    const mayaId = await ctx.db.insert("users", {
      clerkUserId: "seed_user_maya",
      displayName: "Maya Lin",
      contactEmail: "maya.lin@example.test",
      role: "user",
      isTrustedLender: true,
      createdAt: now - 86_400_000 * 30,
      updatedAt: now - 86_400_000 * 30,
    });

    const devonId = await ctx.db.insert("users", {
      clerkUserId: "seed_user_devon",
      displayName: "Devon Patel",
      contactEmail: "devon.patel@example.test",
      role: "user",
      isTrustedLender: false,
      createdAt: now - 86_400_000 * 20,
      updatedAt: now - 86_400_000 * 20,
    });

    const seedTools = [
      {
        ownerId: mayaId,
        name: "18V Brushless Cordless Drill",
        category: "power_tools" as const,
        condition: "like_new" as const,
        description:
          "Includes two charged 2.0Ah lithium batteries, charger, and metric/imperial driver bits.",
        availabilityStatus: "available" as const,
      },
      {
        ownerId: mayaId,
        name: "Bypass Pruning Shears",
        category: "garden" as const,
        condition: "good" as const,
        description:
          "Sharp forged steel blades suited for rose bushes and small fruit tree branches up to 2 cm.",
        availabilityStatus: "available" as const,
      },
      {
        ownerId: devonId,
        name: "Collapsible LED Camping Lantern",
        category: "camping" as const,
        condition: "like_new" as const,
        description:
          "USB-C rechargeable warm/cool diffuser lantern, 40-hour low mode runtime.",
        availabilityStatus: "available" as const,
      },
      {
        ownerId: devonId,
        name: "Stand Mixer with Dough Hook",
        category: "kitchen" as const,
        condition: "good" as const,
        description:
          "5-quart stainless bowl, flat beater, wire whip, and spiral dough hook. Clean and dry before return.",
        availabilityStatus: "available" as const,
      },
      {
        ownerId: mayaId,
        name: "24-Inch Box Beam Spirit Level",
        category: "hand_tools" as const,
        condition: "like_new" as const,
        description:
          "Machined aluminum frame with shock-absorbing end caps for shelves and picture hanging.",
        availabilityStatus: "available" as const,
      },
      {
        ownerId: devonId,
        name: "Electric Pressure Washer (1800 PSI)",
        category: "cleaning" as const,
        condition: "fair" as const,
        description:
          "Comes with 15-degree and 25-degree nozzles plus 25 ft hose for patios and walkways.",
        availabilityStatus: "on_loan" as const,
      },
    ];

    const insertedIds = [];
    for (const t of seedTools) {
      const id = await ctx.db.insert("tools", {
        ...t,
        isDeleted: false,
        createdAt: now - 86_400_000 * 5,
        updatedAt: now - 86_400_000 * 5,
      });
      insertedIds.push(id);
    }

    // Create one overdue loan on the pressure washer so Workflow 2 can be tested immediately
    const pressureWasherId = insertedIds[5];
    if (pressureWasherId) {
      const loanId = await ctx.db.insert("loans", {
        toolId: pressureWasherId,
        lenderId: devonId,
        borrowerId: mayaId,
        startDate: "2026-01-10",
        endDate: "2026-01-14",
        status: "approved",
        borrowerNote: "Washing front walkway before weekend visitors.",
        approvedAt: now - 86_400_000 * 10,
        reminderCount: 1,
        lastReminderSentAt: now - 86_400_000 * 2,
        lastReminderDate: "2026-01-16",
        createdAt: now - 86_400_000 * 11,
        updatedAt: now - 86_400_000 * 2,
      });

      await ctx.db.insert("automationEvents", {
        idempotencyKey: `overdue:${loanId}:2026-01-16`,
        loanId,
        eventType: "loan.overdue_reminder",
        direction: "inbound_from_n8n",
        status: "delivered",
        channel: "n8n_mock_log",
        summary: "Overdue reminder sent (n8n_mock_log)",
        attempts: 1,
        createdAt: now - 86_400_000 * 2,
        updatedAt: now - 86_400_000 * 2,
      });
    }

    return { skipped: false, toolsCreated: insertedIds.length };
  },
});
