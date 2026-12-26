import type { Account } from "../types/account.js";
import type { Voucher } from "../types/voucher.js";

/**
 * VAT Report (Momsrapport / Skattedeklaration moms)
 *
 * All amounts in ören.
 */

export interface VatReportRow {
  readonly accountNumber: string;
  readonly accountName: string;
  readonly amount: number; // credit balance in ören (positive = moms att betala)
}

export interface VatReport {
  /** Utgående moms per rate */
  readonly outputVat: readonly VatReportRow[];
  /** Total utgående moms */
  readonly totalOutputVat: number;
  /** Ingående moms (avdragsgill) */
  readonly inputVat: readonly VatReportRow[];
  /** Total ingående moms */
  readonly totalInputVat: number;
  /** Moms att betala (positive) eller fordran (negative) */
  readonly vatPayable: number;
  readonly unmappedAccounts: readonly string[];
  readonly generatedAt: Date;
}

/**
 * Calculate VAT report from vouchers and accounts.
 *
 * Account classifications determine which balances belong in the report.
 */
export function calculateVatReport(
  vouchers: readonly Voucher[],
  accounts: readonly Account[],
): VatReport {
  const accountMap = new Map(accounts.map((a) => [a.number, a]));

  // Aggregate credit - debit per account
  const balances = new Map<string, number>();
  const usedAccounts = new Set<string>();

  for (const voucher of vouchers) {
    for (const line of voucher.lines) {
      if (line.debit !== 0 || line.credit !== 0) usedAccounts.add(line.accountNumber);
      const existing = balances.get(line.accountNumber) ?? 0;
      balances.set(line.accountNumber, existing + line.credit - line.debit);
    }
  }

  // Build output VAT rows
  const outputVat: VatReportRow[] = [];
  for (const account of accounts.filter(
    (a) => a.vatBox && a.vatBox !== "48" && a.vatBox !== "EXCLUDED",
  )) {
    const accNum = account.number;
    const balance = balances.get(accNum);
    if (balance != null && balance !== 0) {
      outputVat.push({
        accountNumber: accNum,
        accountName: account.name,
        amount: balance, // credit balance is positive
      });
    }
  }
  outputVat.sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));
  const totalOutputVat = outputVat.reduce((sum, r) => sum + r.amount, 0);

  // Build input VAT rows (debit balance → negate to show positive)
  const inputVat: VatReportRow[] = [];
  for (const account of accounts.filter((a) => a.vatBox === "48")) {
    const accNum = account.number;
    const balance = balances.get(accNum);
    if (balance != null && balance !== 0) {
      inputVat.push({
        accountNumber: accNum,
        accountName: account.name,
        amount: -balance, // debit balance stored negative, show positive
      });
    }
  }
  inputVat.sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));
  const totalInputVat = inputVat.reduce((sum, r) => sum + r.amount, 0);

  // Moms att betala = utgående - ingående
  // Positive → skuld till Skatteverket, Negative → fordran
  const vatPayable = totalOutputVat - totalInputVat;

  return {
    outputVat,
    totalOutputVat,
    inputVat,
    totalInputVat,
    vatPayable,
    unmappedAccounts: [...usedAccounts]
      .filter((number) => {
        const account = accountMap.get(number);
        return !account || (account.isVatAccount && !account.vatBox);
      })
      .sort(),
    generatedAt: new Date(),
  };
}
