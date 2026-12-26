import { describe, it, expect, beforeEach } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildTestApp, type MockRepos } from "../test/helpers.js";
import type { Account, Voucher } from "@muninsbok/core/types";

describe("Report routes", () => {
  let app: FastifyInstance;
  let repos: MockRepos;

  beforeEach(async () => {
    const ctx = await buildTestApp();
    app = ctx.app;
    repos = ctx.repos;
  });

  const orgId = "org-1";
  const fyId = "fy-1";

  const accounts: Account[] = [
    { number: "1930", name: "Bank", type: "ASSET", isVatAccount: false, isActive: true },
    { number: "3000", name: "Intäkter", type: "REVENUE", isVatAccount: false, isActive: true },
    { number: "5010", name: "Lokalkostnad", type: "EXPENSE", isVatAccount: false, isActive: true },
  ];

  const vouchers: Voucher[] = [
    {
      id: "v1",
      organizationId: orgId,
      fiscalYearId: fyId,
      number: 1,
      date: new Date("2024-03-01"),
      description: "Medlemsavgift",
      status: "DRAFT",
      lines: [
        { id: "l1", voucherId: "v1", accountNumber: "1930", debit: 50000, credit: 0 },
        { id: "l2", voucherId: "v1", accountNumber: "3000", debit: 0, credit: 50000 },
      ],
      documentIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      id: "v2",
      organizationId: orgId,
      fiscalYearId: fyId,
      number: 2,
      date: new Date("2024-04-01"),
      description: "Hyra",
      status: "DRAFT",
      lines: [
        { id: "l3", voucherId: "v2", accountNumber: "5010", debit: 20000, credit: 0 },
        { id: "l4", voucherId: "v2", accountNumber: "1930", debit: 0, credit: 20000 },
      ],
      documentIds: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ];

  function setupRepos() {
    repos.vouchers.findByFiscalYear.mockResolvedValue(vouchers);
    repos.accounts.findByOrganization.mockResolvedValue(accounts);
  }

  describe("GET /:orgId/reports/trial-balance", () => {
    it("returns trial balance with amounts in kronor", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/trial-balance?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.rows).toBeDefined();
      // Amounts should be converted from ören to kronor
      expect(data.totalDebit).toBe(data.totalCredit);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/trial-balance`,
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/income-statement", () => {
    it("returns income statement with amounts in kronor", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/income-statement?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.revenues).toBeDefined();
      expect(data.expenses).toBeDefined();
      expect(data.netResult).toBeDefined();
      // 500 kr income - 200 kr expenses = 300 kr net
      expect(data.netResult).toBe(300);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/income-statement`,
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/balance-sheet", () => {
    it("returns balance sheet with amounts in kronor", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/balance-sheet?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.assets).toBeDefined();
      expect(data.liabilities).toBeDefined();
      expect(data.equity).toBeDefined();
      expect(data.generatedAt).toBeDefined();
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/balance-sheet`,
      });

      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/journal (Grundbok)", () => {
    it("returns journal with entries sorted by date", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/journal?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.entries).toBeDefined();
      expect(data.entries).toHaveLength(2);
      // v1 is March, v2 is April → already in order
      expect(data.entries[0].voucherNumber).toBe(1);
      expect(data.entries[1].voucherNumber).toBe(2);
      // Amounts in kronor
      expect(data.totalDebit).toBe(data.totalCredit);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/journal`,
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/general-ledger (Huvudbok)", () => {
    it("returns general ledger grouped by account", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/general-ledger?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.accounts).toBeDefined();
      // 3 accounts with transactions: 1930, 3000, 5010
      expect(data.accounts).toHaveLength(3);
      // Sorted by account number
      expect(data.accounts[0].accountNumber).toBe("1930");
      // Running balance
      const bank = data.accounts[0];
      expect(bank.transactions).toHaveLength(2);
      expect(bank.closingBalance).toBe(300); // (500 - 200) kr
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/general-ledger`,
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/voucher-list (Verifikationslista)", () => {
    it("returns voucher list sorted by number", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/voucher-list?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.entries).toBeDefined();
      expect(data.count).toBe(2);
      expect(data.entries[0].voucherNumber).toBe(1);
      expect(data.entries[1].voucherNumber).toBe(2);
      expect(data.totalDebit).toBe(data.totalCredit);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/voucher-list`,
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe("GET /:orgId/reports/vat-declaration (SKV Momsdeklaration)", () => {
    const vatAccounts: Account[] = [
      { number: "1910", name: "Kassa", type: "ASSET", isVatAccount: false, isActive: true },
      {
        number: "2610",
        name: "Utgående moms 25%",
        type: "LIABILITY",
        isVatAccount: true,
        vatBox: "10",
        isActive: true,
      },
      {
        number: "2640",
        name: "Ingående moms",
        type: "LIABILITY",
        isVatAccount: true,
        vatBox: "48",
        isActive: true,
      },
      {
        number: "3001",
        name: "Försäljning 25%",
        type: "REVENUE",
        isVatAccount: false,
        isActive: true,
      },
      { number: "4000", name: "Inköp", type: "EXPENSE", isVatAccount: false, isActive: true },
      {
        number: "2440",
        name: "Leverantörsskulder",
        type: "LIABILITY",
        isVatAccount: false,
        isActive: true,
      },
    ];

    const vatVouchers: Voucher[] = [
      {
        id: "v1",
        organizationId: orgId,
        fiscalYearId: fyId,
        number: 1,
        date: new Date("2024-03-01"),
        description: "Försäljning 25% moms",
        status: "DRAFT",
        lines: [
          { id: "l1", voucherId: "v1", accountNumber: "1910", debit: 12500, credit: 0 },
          { id: "l2", voucherId: "v1", accountNumber: "3001", debit: 0, credit: 10000 },
          { id: "l3", voucherId: "v1", accountNumber: "2610", debit: 0, credit: 2500 },
        ],
        documentIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "v2",
        organizationId: orgId,
        fiscalYearId: fyId,
        number: 2,
        date: new Date("2024-04-01"),
        description: "Inköp",
        status: "DRAFT",
        lines: [
          { id: "l4", voucherId: "v2", accountNumber: "4000", debit: 8000, credit: 0 },
          { id: "l5", voucherId: "v2", accountNumber: "2640", debit: 2000, credit: 0 },
          { id: "l6", voucherId: "v2", accountNumber: "2440", debit: 0, credit: 10000 },
        ],
        documentIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    it("returns SKV declaration with amounts in whole kronor", async () => {
      repos.vouchers.findByFiscalYear.mockResolvedValue(vatVouchers);
      repos.accounts.findByOrganization.mockResolvedValue(vatAccounts);

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/vat-declaration?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;

      // 2500 öre / 0.25 = 10000 öre = 100 kr
      expect(data.ruta05).toBe(100);
      // 2500 öre → 25 kr
      expect(data.ruta10).toBe(25);
      // 2000 öre → 20 kr
      expect(data.ruta48).toBe(20);
      // 25 - 20 = 5 kr
      expect(data.ruta49).toBe(5);
      expect(data.generatedAt).toBeDefined();
      expect(data.boxes).toBeDefined();
    });

    it("includes 2641 in both VAT reports for the selected period", async () => {
      const purchase: Voucher = {
        ...vatVouchers[1]!,
        id: "v3",
        date: new Date("2024-05-01"),
        lines: [
          { id: "l7", voucherId: "v3", accountNumber: "2641", debit: 2500, credit: 0 },
          { id: "l8", voucherId: "v3", accountNumber: "2440", debit: 0, credit: 2500 },
        ],
      };
      repos.vouchers.findByFiscalYear.mockResolvedValue([...vatVouchers, purchase]);
      repos.accounts.findByOrganization.mockResolvedValue([
        ...vatAccounts,
        {
          number: "2641",
          name: "Debiterad ingående moms",
          type: "LIABILITY",
          isVatAccount: true,
          vatBox: "48",
          isActive: true,
        },
      ]);
      const query = `fiscalYearId=${fyId}&startDate=2024-05-01&endDate=2024-05-31`;

      const report = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/vat?${query}`,
      });
      expect(report.statusCode).toBe(200);
      expect(JSON.parse(report.body).data).toMatchObject({
        inputVat: [{ accountNumber: "2641", accountName: "Debiterad ingående moms", amount: 25 }],
        totalInputVat: 25,
        vatPayable: -25,
      });

      const declaration = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/vat-declaration?${query}`,
      });
      expect(declaration.statusCode).toBe(200);
      expect(JSON.parse(declaration.body).data).toMatchObject({ ruta48: 25, ruta49: -25 });
    });

    it("returns warnings in both reports for used unmapped VAT accounts", async () => {
      const purchase = vatVouchers[1]!;
      repos.vouchers.findByFiscalYear.mockResolvedValue(vatVouchers);
      repos.accounts.findByOrganization.mockResolvedValue(
        vatAccounts.map((account) =>
          account.number === "2640" ? { ...account, vatBox: null } : account,
        ),
      );
      expect(purchase.lines.some((line) => line.accountNumber === "2640")).toBe(true);
      for (const path of ["vat", "vat-declaration"]) {
        const res = await app.inject({
          method: "GET",
          url: `/api/organizations/${orgId}/reports/${path}?fiscalYearId=${fyId}`,
        });
        expect(res.statusCode).toBe(200);
        expect(JSON.parse(res.body).data.unmappedAccounts).toEqual(["2640"]);
      }
    });

    it("returns zero declaration when no VAT activity", async () => {
      repos.vouchers.findByFiscalYear.mockResolvedValue([]);
      repos.accounts.findByOrganization.mockResolvedValue(vatAccounts);

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/vat-declaration?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.ruta05).toBe(0);
      expect(data.ruta10).toBe(0);
      expect(data.ruta48).toBe(0);
      expect(data.ruta49).toBe(0);
      expect(data.boxes).toHaveLength(0);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/vat-declaration`,
      });
      expect(res.statusCode).toBe(400);
    });
  });

  // ── Period Report ──────────────────────────────────────────

  describe("GET /:orgId/reports/period", () => {
    it("returns monthly period report with amounts in kronor", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/period?fiscalYearId=${fyId}&periodType=month`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.periodType).toBe("month");
      expect(data.periods).toBeDefined();
      expect(data.periods.length).toBeGreaterThanOrEqual(1);
      // Voucher 1: 500 kr income in March, Voucher 2: 200 kr expense in April
      const mar = data.periods.find((p: { label: string }) => p.label === "2024-03");
      expect(mar).toBeDefined();
      expect(mar.income).toBe(500);
      const apr = data.periods.find((p: { label: string }) => p.label === "2024-04");
      expect(apr).toBeDefined();
      expect(apr.expenses).toBe(200);
      expect(data.totalIncome).toBe(500);
      expect(data.totalExpenses).toBe(200);
      expect(data.totalResult).toBe(300);
    });

    it("returns quarterly period report", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/period?fiscalYearId=${fyId}&periodType=quarter`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.periodType).toBe("quarter");
      // March → Q1, April → Q2
      expect(data.periods).toHaveLength(2);
      expect(data.periods[0].label).toBe("2024 Q1");
      expect(data.periods[1].label).toBe("2024 Q2");
    });

    it("defaults to month when periodType is omitted", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/period?fiscalYearId=${fyId}`,
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body).data;
      expect(data.periodType).toBe("month");
    });

    it("returns 400 for invalid periodType", async () => {
      setupRepos();

      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/period?fiscalYearId=${fyId}&periodType=week`,
      });

      expect(res.statusCode).toBe(400);
    });

    it("returns 400 when fiscalYearId missing", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/organizations/${orgId}/reports/period`,
      });
      expect(res.statusCode).toBe(400);
    });
  });
});
