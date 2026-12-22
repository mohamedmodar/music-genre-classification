import type { ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link } from "react-router";
import { ApiError, errorMessage } from "@/api";
import { Alert, Button, Field } from "@/components/ui";
import { DemoBanner, Wordmark } from "@/components/AppShell";
import { useAuth } from "@/features/auth/AuthProvider";
import { loginSchema, registerSchema, type LoginValues, type RegisterValues } from "@/features/auth/schemas";

function AuthLayout({ title, children, footer }: { title: string; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <DemoBanner />
      <div className="mx-auto w-full max-w-md flex-1 px-4 py-10 sm:py-16">
        <Link to="/" aria-label="TuneTag home">
          <Wordmark />
        </Link>
        <h1 className="type-heading mt-10 text-3xl">{title}</h1>
        <div className="mt-6 rounded-[var(--radius-panel)] bg-panel p-6">{children}</div>
        <p className="mt-6 text-sm text-graphite">{footer}</p>
      </div>
    </div>
  );
}

const linkCls = "font-semibold text-ink underline decoration-rule underline-offset-4 hover:decoration-ink";

export function LoginPage() {
  const { login } = useAuth();
  const { register, handleSubmit, setError, formState } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (values) => {
    try {
      await login(values);
    } catch (e) {
      setError("root", { message: errorMessage(e) });
    }
  });

  return (
    <AuthLayout
      title="Log in"
      footer={
        <>
          New to TuneTag? <Link to="/register" className={linkCls}>Create an account</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="grid gap-5">
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        <Button type="submit" disabled={isSubmitting} className="mt-1 w-full py-3">
          {isSubmitting ? "Logging in" : "Log in"}
        </Button>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register: signUp } = useAuth();
  const { register, handleSubmit, setError, formState } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async ({ email, password }) => {
    try {
      await signUp({ email, password });
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_TAKEN") setError("email", { message: e.message });
      else setError("root", { message: errorMessage(e) });
    }
  });

  return (
    <AuthLayout
      title="Create your account"
      footer={
        <>
          Already have an account? <Link to="/login" className={linkCls}>Log in</Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="grid gap-5">
        {errors.root && <Alert>{errors.root.message}</Alert>}
        <Field label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register("email")} />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          hint="At least 10 characters."
          error={errors.password?.message}
          {...register("password")}
        />
        <Field label="Confirm password" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register("confirm")} />
        <Button type="submit" disabled={isSubmitting} className="mt-1 w-full py-3">
          {isSubmitting ? "Creating account" : "Create account"}
        </Button>
      </form>
    </AuthLayout>
  );
}
