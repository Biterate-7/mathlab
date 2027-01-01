"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { chooseTheme, useTheme } from "@/lib/theme/store";
import { THEME_CHOICES, type ThemeChoice as Choice } from "@/lib/theme/theme";

const OPTIONS: Record<Choice, { label: string; icon: LucideIcon }> = {
  light: { label: "Light", icon: Sun },
  dark: { label: "Dark", icon: Moon },
  system: { label: "System", icon: Monitor },
};

export function ThemeChoice() {
  const chosen = useTheme((s) => s.choice);
  return (
    <fieldset className="grid grid-cols-3 gap-2">
      <legend className="sr-only">Theme</legend>
      {THEME_CHOICES.map((choice) => {
        const { label, icon: Icon } = OPTIONS[choice];
        const isChosen = chosen === choice;
        return (
          <label
            key={choice}
            className={`relative flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-accent ${
              isChosen ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-muted hover:bg-hover hover:text-ink"
            }`}
          >
            <input type="radio" name="theme" value={choice} checked={isChosen} data-autofocus={isChosen ? "" : undefined} onChange={() => chooseTheme(choice)} className="sr-only" />
            <Icon size={15} aria-hidden />
            {label}
          </label>
        );
      })}
    </fieldset>
  );
}
