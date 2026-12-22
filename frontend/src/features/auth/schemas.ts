import { z } from "zod";

export const loginSchema = z.object({
  email: z.email("Enter an email address, like name@example.com."),
  password: z.string().min(1, "Enter your password."),
});

export const registerSchema = z
  .object({
    email: z.email("Enter an email address, like name@example.com."),
    password: z
      .string()
      .min(10, "Use at least 10 characters.")
      .max(128, "Use 128 characters or fewer."),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "The passwords don't match." });

export type LoginValues = z.infer<typeof loginSchema>;
export type RegisterValues = z.infer<typeof registerSchema>;
