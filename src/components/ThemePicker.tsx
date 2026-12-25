import { useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { Button } from '@monority/ui/button';
import { useTheme } from '@monority/ui/hooks';
import { Popover } from '@monority/ui/popover';

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', hint: 'Clair neutre', bg: '#ffffff', fg: '#18181b', accent: '#2563eb' },
  { id: 'sand', label: 'Sand', hint: 'Papier chaud', bg: '#f6f2ea', fg: '#27231e', accent: '#b45309' },
  { id: 'dark', label: 'Dark', hint: 'Sombre standard', bg: '#111113', fg: '#f4f4f5', accent: '#3b82f6' },
  { id: 'slate', label: 'Slate', hint: 'Ardoise froide', bg: '#0f172a', fg: '#f1f5f9', accent: '#38bdf8' },
  { id: 'night', label: 'Night', hint: 'Nuit profonde', bg: '#16161e', fg: '#e2e8f0', accent: '#818cf8' },
  { id: 'copper', label: 'Copper', hint: 'Sombre chaud', bg: '#171311', fg: '#f5efe8', accent: '#d97706' },
  { id: 'oled', label: 'OLED', hint: 'Noir pur #000', bg: '#000000', fg: '#ffffff', accent: '#3b82f6' },
  { id: 'high-contrast', label: 'Contraste', hint: 'Contraste élevé', bg: '#050505', fg: '#ffffff', accent: '#facc15' },
  { id: 'system', label: 'Système', hint: 'Suit l’OS', bg: 'linear-gradient(135deg,#fff 50%,#111113 50%)', fg: '#71717a', accent: '#3b82f6' },
] as const;

const ACCENT_OPTIONS = [
  { id: 'neutral', label: 'Neutre', color: '#71717a' },
  { id: 'blue', label: 'Bleu', color: '#2563eb' },
  { id: 'cyan', label: 'Cyan', color: '#0891b2' },
  { id: 'indigo', label: 'Indigo', color: '#4f46e5' },
  { id: 'violet', label: 'Violet', color: '#7c3aed' },
  { id: 'green', label: 'Vert', color: '#16a34a' },
  { id: 'amber', label: 'Ambre', color: '#d97706' },
  { id: 'orange', label: 'Orange', color: '#ea580c' },
  { id: 'rose', label: 'Rose', color: '#e11d48' },
] as const;

interface ThemePickerProps {
  compact?: boolean;
}

export function ThemePicker({ compact = false }: ThemePickerProps) {
  const { theme, resolvedTheme, setTheme, accent, setAccent } = useTheme();
  const [open, setOpen] = useState(false);

  const activeMeta =
    THEME_OPTIONS.find((t) => t.id === theme) ??
    THEME_OPTIONS.find((t) => t.id === resolvedTheme) ??
    THEME_OPTIONS[2];

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      align="end"
      side="bottom"
      contentClassName="w-72 p-3"
      trigger={
        <Button
          variant="outline"
          size="sm"
          iconLeading={<Palette className="h-3.5 w-3.5" />}
          aria-label="Choisir le thème Monority"
          title={`Thème actif : ${activeMeta.label}`}
        >
          {!compact && <span className="hidden sm:inline">{activeMeta.label}</span>}
        </Button>
      }
    >
      <div className="space-y-3">
        <div>
          <p className="text-xs font-semibold text-[var(--mr-text-primary)]">
            Thèmes @monority/ui
          </p>
          <p className="text-[11px] text-[var(--mr-text-secondary)]">
            Basculer la palette et la teinte d’accentuation
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {THEME_OPTIONS.map((item) => {
            const selected = theme === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTheme(item.id);
                }}
                className={`flex flex-col items-start gap-1 rounded-md border px-2 py-1.5 text-left transition-colors ${
                  selected
                    ? 'border-[var(--mr-accent-solid)] bg-[var(--mr-bg-sunken)]'
                    : 'border-[var(--mr-border-default)] hover:bg-[var(--mr-bg-sunken)]'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className="h-3.5 w-6 rounded-sm border border-black/15"
                    style={{ background: item.bg }}
                  />
                  {selected && <Check className="h-3 w-3 text-[var(--mr-accent-solid)]" />}
                </div>
                <span className="text-[11px] font-medium leading-tight text-[var(--mr-text-primary)]">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="border-t border-[var(--mr-border-subtle)] pt-2.5">
          <p className="mb-1.5 text-[11px] font-medium text-[var(--mr-text-secondary)]">
            Accentuation
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {ACCENT_OPTIONS.map((item) => {
              const selected = accent === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAccent(item.id)}
                  title={item.label}
                  aria-label={`Accent ${item.label}`}
                  className={`flex h-6 w-6 items-center justify-center rounded-full border transition-transform ${
                    selected
                      ? 'scale-110 border-[var(--mr-text-primary)]'
                      : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: item.color }}
                >
                  {selected && <Check className="h-3 w-3 text-white" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Popover>
  );
}
