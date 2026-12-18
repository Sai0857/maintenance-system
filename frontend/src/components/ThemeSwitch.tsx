import { useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

const themes = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Night", icon: Moon },
] as const;

export function ThemeSwitch() {
  const [mode, setMode] = useState(() => document.documentElement.dataset.theme ?? "system");
  const active = themes.find((theme) => theme.value === mode) ?? themes[0];
  const Icon = active.icon;

  return (
    <label className="relative flex size-11 shrink-0 items-center justify-center rounded-xl bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-blue-500">
      <Icon size={18} aria-hidden="true" />
      <select
        aria-label="Appearance"
        title={`Appearance: ${active.label}`}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        value={active.value}
        onChange={(event) => {
          const theme = event.target.value;
          setMode(theme);
          if (theme === "system") delete document.documentElement.dataset.theme;
          else document.documentElement.dataset.theme = theme;
          try {
            localStorage.setItem("ecmms-theme", theme);
          } catch {
            // The current tab can still change appearance when storage is unavailable.
          }
        }}
      >
        {themes.map((theme) => <option key={theme.value} value={theme.value}>{theme.label}</option>)}
      </select>
    </label>
  );
}
