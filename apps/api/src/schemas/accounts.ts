import { z } from "zod";
import { accountNumberField, accountTypeEnum, nameField } from "./fields.js";
import { VAT_BOXES } from "@muninsbok/core/types";

export const createAccountSchema = z.object({
  number: accountNumberField,
  name: nameField,
  type: accountTypeEnum,
  isVatAccount: z.boolean().optional(),
  vatBox: z.enum(VAT_BOXES).nullable().optional(),
});

export const updateAccountSchema = z.object({
  name: nameField.optional(),
  type: accountTypeEnum.optional(),
  isVatAccount: z.boolean().optional(),
  vatBox: z.enum(VAT_BOXES).nullable().optional(),
});
