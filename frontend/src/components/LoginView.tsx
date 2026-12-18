import { useEffect, useState, type FormEvent } from "react";
import { Building2, Eye, EyeOff } from "lucide-react";
import { api } from "../api";
import type { Employee } from "../types";
import { useBackAction } from "../workspaceBack";

interface LoginViewProps {
  onLoginSuccess: (token: string, user: Employee) => void;
}

const inputClassName =
  "w-full rounded-lg border border-slate-300 bg-white px-3.5 py-3 text-sm text-slate-900 focus-visible:border-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 read-only:bg-slate-50";
const linkClassName = "text-sm font-medium text-blue-700 hover:underline";

const headings = { login: "Sign in", register: "Register", recovery: "Forgot password" };

export function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [mode, setMode] = useState<keyof typeof headings>("login");
  const [employeeId, setEmployeeId] = useState("");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [options, setOptions] = useState<Awaited<ReturnType<typeof api.authOptions>>>();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.authOptions().then(setOptions).catch(() => setOptions(undefined));
  }, []);

  const openMode = (nextMode: keyof typeof headings) => {
    setMode(nextMode);
    setPassword("");
    setShowPassword(false);
    setError(null);
    setMessage(null);
  };
  useBackAction(mode !== "login", () => { if (!loading) openMode("login"); }, 10);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;

    const id = employeeId.trim();
    if (!id) {
      setError("Enter your Employee ID.");
      return;
    }

    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      if (mode === "login") {
        const response = await api.login(id, password);
        onLoginSuccess(response.access_token, response.user);
      } else if (mode === "register") {
        const response = await api.register({
          employee_id: id, email: email.trim(), full_name: fullName.trim(),
          department_id: Number(departmentId), password,
        });
        openMode("login");
        setMessage(response.message);
      } else {
        const response = await api.forgotPassword(id, email.trim());
        openMode("login");
        setMessage(response.message);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-100 px-4 py-8 sm:px-6">
      <section
        aria-labelledby="login-heading"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-9"
      >
        <div className="mb-7">
          <span className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
            <Building2 aria-hidden="true" className="h-5 w-5" />
          </span>
          <p className="text-sm font-medium text-slate-600">Employee Complaint &amp; Maintenance System</p>
          <h1 id="login-heading" className="mt-1 text-3xl font-semibold tracking-tight text-slate-950">
            {headings[mode]}
          </h1>
        </div>

        {message && <p role="status" className="mb-5 rounded-lg bg-teal-50 px-3.5 py-2.5 text-sm text-teal-900">{message}</p>}
        {mode === "recovery" && (
          <p className="mb-5 text-sm text-slate-600">Enter your Employee ID and work email to request a reset from an administrator.</p>
        )}
        <form onSubmit={handleSubmit} aria-busy={loading} className="space-y-5">
          {mode !== "login" && (
            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-sm font-medium text-slate-800">Work email</label>
              <input id="auth-email" type="email" autoComplete="email" maxLength={180} required
                readOnly={loading} value={email} onChange={(event) => setEmail(event.target.value)} className={inputClassName} />
            </div>
          )}

          {mode === "register" && (
            <>
              <div>
                <label htmlFor="auth-name" className="mb-1.5 block text-sm font-medium text-slate-800">Full name</label>
                <input id="auth-name" autoComplete="name" minLength={2} maxLength={140} required
                  readOnly={loading} value={fullName} onChange={(event) => setFullName(event.target.value)} className={inputClassName} />
              </div>
              <div>
                <label htmlFor="auth-department" className="mb-1.5 block text-sm font-medium text-slate-800">Department</label>
                <select id="auth-department" required disabled={loading} value={departmentId}
                  onChange={(event) => setDepartmentId(event.target.value)} className={inputClassName}>
                  <option value="">Select a department</option>
                  {options?.departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
              </div>
            </>
          )}

          <div>
            <label htmlFor="login-employee-id" className="mb-1.5 block text-sm font-medium text-slate-800">
              Employee ID
            </label>
            <input
              id="login-employee-id"
              name="username"
              type="text"
              autoComplete="username"
              autoCapitalize="characters"
              spellCheck={false}
              required
              readOnly={loading}
              value={employeeId}
              onChange={(event) => setEmployeeId(event.target.value)}
              className={inputClassName}
            />
          </div>

          {mode !== "recovery" && <div>
            <label htmlFor="login-password" className="mb-1.5 block text-sm font-medium text-slate-800">
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={mode === "register" ? 8 : undefined}
                maxLength={mode === "register" ? 72 : 128}
                required
                readOnly={loading}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={`${inputClassName} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-controls="login-password"
                className="absolute inset-y-1 right-1 inline-flex w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {showPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
              </button>
            </div>
            {mode === "register" && <p className="mt-1.5 text-xs text-slate-500">Use at least 8 characters.</p>}
          </div>}

          {error && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-700 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60"
          >
            {loading ? "Please wait…" : mode === "recovery" ? "Request password reset" : headings[mode]}
          </button>
        </form>
        <div className="mt-5 flex flex-wrap justify-between gap-3">
          {mode === "login" ? (
            <>
              <button type="button" disabled={loading} className={linkClassName} onClick={() => openMode("register")}>Register</button>
              <button type="button" disabled={loading} className={linkClassName} onClick={() => openMode("recovery")}>Forgot password?</button>
            </>
          ) : (
            <button type="button" disabled={loading} className={linkClassName} onClick={() => openMode("login")}>Back to sign in</button>
          )}
        </div>
        {mode === "login" && options?.demo && (
          <details className="mt-6 border-t border-slate-200 pt-4 text-sm text-slate-600">
            <summary className="cursor-pointer font-medium text-slate-700">Demo credentials</summary>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt>Employee ID</dt><dd className="font-mono">{options.demo.employee_id}</dd>
              <dt>Password</dt><dd className="font-mono">{options.demo.password}</dd>
            </dl>
          </details>
        )}
      </section>
    </main>
  );
}
