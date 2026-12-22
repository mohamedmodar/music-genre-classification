import { z } from "zod";

const email = z
  .email("Enter an email address, like name@example.com.")
  .max(254)
  .transform((e) => e.trim().toLowerCase());

export const registerSchema = z.object({
  email,
  password: z.string().min(10, "Use at least 10 characters.").max(128, "Use 128 characters or fewer."),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
