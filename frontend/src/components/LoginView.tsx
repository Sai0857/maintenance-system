import React, { useEffect, useState } from "react";
import { ArrowRight, Building2, Lock, ShieldCheck, Smartphone, UserCheck } from "lucide-react";
import { api } from "../api";
import type { Employee } from "../types";
import { ROLE_META } from "../utils";

interface LoginViewProps {
  onLoginSuccess: (token: string, user: Employee) => void;
}

export function LoginView({ onLoginSuccess }: LoginViewProps) {
  const [employeeId, setEmployeeId] = useState("EMP-1001");
  const [password, setPassword] = useState("Pass@123");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<Employee[]>([]);

  useEffect(() => {
    api
      .demoAccounts()
      .then(setDemoAccounts)
      .catch(() => setDemoAccounts([]));
  }, []);

  const performLogin = async (empId: string, pwd: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(empId, pwd);
      onLoginSuccess(res.access_token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 flex flex-col justify-center px-4 py-8">
      <div className="mx-auto grid w-full max-w-5xl gap-8 lg:grid-cols-12 items-center">
        {/* Left Hero Summary */}
        <div className="lg:col-span-6 text-white space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-blue-400/30 bg-blue-500/10 px-3.5 py-1.5 text-xs font-medium text-blue-200">
            <Smartphone className="h-3.5 w-3.5 text-teal-400" />
            Mobile-First Workplace Operations Platform
          </div>
          <div>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
              Employee Complaint &amp; Maintenance System
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-300 leading-relaxed">
              Standardize workplace issue reporting, photo-verified triage, technician dispatch,
              SLA escalation, and employee closure confirmation in one unified workspace.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
              <div className="font-semibold text-teal-300">Camera &amp; QR Reporting</div>
              <p className="mt-1 text-slate-300">
                Snap live photos or scan equipment QR codes to auto-fill location &amp; asset details.
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
              <div className="font-semibold text-blue-300">8-Stage Audit Trail</div>
              <p className="mt-1 text-slate-300">
                Every verification, assignment, parts hold, and confirmation is permanently logged.
              </p>
            </div>
          </div>
        </div>

        {/* Right Sign-in Card */}
        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-2xl">
            <div className="flex items-center gap-3 mb-6">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/20">
                <Building2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">Sign in to ECMMS</h2>
                <p className="text-xs text-slate-500">Use your unique Employee ID and password</p>
              </div>
            </div>

            {error && (
              <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                performLogin(employeeId, password);
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Employee ID
                </label>
                <div className="relative">
                  <UserCheck className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={employeeId}
                    onChange={(e) => setEmployeeId(e.target.value)}
                    placeholder="e.g. EMP-1001"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2.5 text-sm font-mono uppercase text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                {loading ? "Signing in..." : "Sign In"}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {demoAccounts.length > 0 && (
              <div className="mt-6 border-t border-slate-100 pt-5">
                <div className="flex items-center justify-between mb-2.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                    <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
                    Quick Role Switcher (Pilot Demo · Password: <code className="font-mono">Pass@123</code>)
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-80 overflow-y-auto pr-1">
                  {demoAccounts.map((acc) => {
                    const rm = ROLE_META[acc.role];
                    return (
                      <button
                        key={acc.employee_id}
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          setEmployeeId(acc.employee_id);
                          setPassword("Pass@123");
                          performLogin(acc.employee_id, "Pass@123");
                        }}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-left hover:border-blue-400 hover:bg-blue-50/60 transition-colors"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {acc.full_name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {acc.employee_id}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${rm.badgeClass}`}
                        >
                          {rm.shortLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
