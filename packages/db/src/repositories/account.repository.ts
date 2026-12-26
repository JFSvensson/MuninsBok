import type { PrismaClient } from "../generated/prisma/client.js";
import type {
  Account,
  CreateAccountInput,
  UpdateAccountInput,
  AccountError,
  IAccountRepository,
} from "@muninsbok/core/types";
import { ok, err, type Result, isValidAccountNumber } from "@muninsbok/core/types";
import { toAccount } from "../mappers.js";

export class AccountRepository implements IAccountRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findByOrganization(organizationId: string): Promise<Account[]> {
    const accounts = await this.prisma.account.findMany({
      where: { organizationId },
      orderBy: { number: "asc" },
    });
    return accounts.map(toAccount);
  }

  async findActive(organizationId: string): Promise<Account[]> {
    const accounts = await this.prisma.account.findMany({
      where: { organizationId, isActive: true },
      orderBy: { number: "asc" },
    });
    return accounts.map(toAccount);
  }

  async findByNumber(organizationId: string, number: string): Promise<Account | null> {
    const account = await this.prisma.account.findUnique({
      where: {
        organizationId_number: { organizationId, number },
      },
    });
    return account ? toAccount(account) : null;
  }

  async create(
    organizationId: string,
    input: CreateAccountInput,
  ): Promise<Result<Account, AccountError>> {
    if (!isValidAccountNumber(input.number)) {
      return err({
        code: "INVALID_NUMBER",
        message: "Kontonumret måste vara 4 siffror (1000-8999)",
      });
    }

    if (!input.name || input.name.trim().length === 0) {
      return err({
        code: "INVALID_NAME",
        message: "Kontonamn måste anges",
      });
    }

    // Check for duplicate
    const existing = await this.prisma.account.findUnique({
      where: {
        organizationId_number: { organizationId, number: input.number },
      },
    });

    if (existing) {
      return err({
        code: "DUPLICATE_NUMBER",
        message: `Konto ${input.number} finns redan`,
      });
    }

    const account = await this.prisma.account.create({
      data: {
        organizationId,
        number: input.number,
        name: input.name.trim(),
        type: input.type,
        isVatAccount: input.isVatAccount ?? false,
        vatBox: input.vatBox ?? null,
        isActive: true,
      },
    });

    return ok(toAccount(account));
  }

  async createMany(organizationId: string, inputs: CreateAccountInput[]): Promise<number> {
    const result = await this.prisma.account.createMany({
      data: inputs.map((input) => ({
        organizationId,
        number: input.number,
        name: input.name,
        type: input.type,
        isVatAccount: input.isVatAccount ?? false,
        vatBox: input.vatBox ?? null,
        isActive: true,
      })),
      skipDuplicates: true,
    });
    return result.count;
  }

  async deactivate(organizationId: string, number: string): Promise<boolean> {
    try {
      await this.prisma.account.update({
        where: {
          organizationId_number: { organizationId, number },
        },
        data: { isActive: false },
      });
      return true;
    } catch {
      return false;
    }
  }

  async update(
    organizationId: string,
    number: string,
    input: UpdateAccountInput,
  ): Promise<Result<Account, AccountError>> {
    const existing = await this.prisma.account.findUnique({
      where: {
        organizationId_number: { organizationId, number },
      },
    });

    if (!existing) {
      return err({ code: "NOT_FOUND", message: `Konto ${number} hittades inte` });
    }

    if (input.name != null && input.name.trim().length === 0) {
      return err({ code: "INVALID_NAME", message: "Kontonamn måste anges" });
    }

    const account = await this.prisma.account.update({
      where: {
        organizationId_number: { organizationId, number },
      },
      data: {
        ...(input.name != null && { name: input.name.trim() }),
        ...(input.type != null && { type: input.type }),
        ...(input.isVatAccount != null && { isVatAccount: input.isVatAccount }),
        ...(input.vatBox !== undefined && { vatBox: input.vatBox }),
      },
    });

    return ok(toAccount(account));
  }
}
