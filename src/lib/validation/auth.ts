import { z } from "zod";
import { emailSchema, phoneSchema } from "./common";

export const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(72, "Use at most 72 characters")
  .regex(/[A-Za-z]/, "Include a letter")
  .regex(/\d/, "Include a number");

export const signInSchema = z.object({ email: emailSchema, password: z.string().min(1, "Enter your password") });
export const magicLinkSchema = z.object({ email: emailSchema });
export const phoneOtpSchema = z.object({ phone: phoneSchema });
export const verifyOtpSchema = z.object({ phone: phoneSchema, token: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") });
export const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name").max(120),
  email: emailSchema,
  password: passwordSchema,
});
export const forgotSchema = z.object({ email: emailSchema });
export const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "Passwords don't match", path: ["confirm"] });
