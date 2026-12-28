import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Copy,
  FolderGit2,
  FolderSearch,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import { Kbd } from '@monority/ui/kbd';
import type {
  ActiveSection,
  EnvVarEntry,
  ProjectDetailTab,
  RepoEntry,
  RunbookCommand,
  ServiceEntry,
  ToolsTab,
} from '../types';

interface CommandPaletteProps {
  open: boolean;
  projects: RepoEntry[];
  envVars: EnvVarEntry[];
  services: ServiceEntry[];
  runbooks: RunbookCommand[];
  onClose: () => void;
  onNavigate: (section: ActiveSection) => void;
  onOpenProject: (projectId: string, tab?: ProjectDetailTab) => void;
  onOpenTools: (tab: ToolsTab) => void;
  onCopyText: (label: string, text: string) => void;
  onSyncAll: () => void;
  onAuditAllDeps: () => void;
  onOpenLocalScanner: () => void;
  onOpenVaultModal: () => void;
  onToggleConsole: () => void;
}

interface PaletteEntry {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  icon: typeof Search;
  actionLabel?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  projects,
  envVars,
  services,
  runbooks,
  onClose,
  onNavigate,
  onOpenProject,
  onOpenTools,
  onCopyText,
  onSyncAll,
  onAuditAllDeps,
  onOpenLocalScanner,
  onOpenVaultModal,
  onToggleConsole,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [
      {
        id: 'act-console',
        group: 'Actions',
        title: 'Ouvrir / fermer la console intégrée (Ctrl+`)',
        subtitle: 'Voir les logs de synchro en direct et exécuter des commandes rapides',
        icon: Terminal,
        run: () => {
          onClose();
          onToggleConsole();
        },
      },
      {
        id: 'act-scan',
        group: 'Actions',
        title: 'Scanner un dossier sur mon PC',
        subtitle: 'Importer versions, dépendances et variables .env',
        icon: FolderSearch,
        run: () => {
          onClose();
          onOpenLocalScanner();
        },
      },
      {
        id: 'act-sync',
        group: 'Actions',
        title: 'Synchroniser tous les dépôts GitHub',
        subtitle: 'Mettre à jour versions, releases et documentation',
        icon: RefreshCw,
        run: () => {
          onClose();
          onSyncAll();
        },
      },
      {
        id: 'act-audit',
        group: 'Actions',
        title: 'Auditer toutes les dépendances & CVE',
        subtitle: 'Vérifier les mises à jour npm/Cargo et vulnérabilités OSV.dev',
        icon: ShieldAlert,
        run: () => {
          onClose();
          onAuditAllDeps();
        },
      },
      {
        id: 'act-vault',
        group: 'Actions',
        title: 'Sauvegarde chiffrée AES-256-GCM',
        subtitle: 'Exporter ou restaurer ton coffre',
        icon: Lock,
        run: () => {
          onClose();
          onOpenVaultModal();
        },
      },
      {
        id: 'nav-overview',
        group: 'Navigation',
        title: 'Accueil',
        subtitle: 'Alertes du jour et raccourcis',
        icon: LayoutDashboard,
        run: () => {
          onNavigate('overview');
          onClose();
        },
      },
      {
        id: 'nav-projects',
        group: 'Navigation',
        title: 'Projets',
        subtitle: 'Liste des dépôts, PC vs GitHub, dépendances et .env',
        icon: FolderGit2,
        run: () => {
          onNavigate('projects');
          onClose();
        },
      },
      {
        id: 'nav-services',
        group: 'Navigation',
        title: 'Services & Domaines',
        subtitle: 'Uptime, certificats SSL, ports locaux et DNS',
        icon: Globe,
        run: () => {
          onNavigate('services');
          onClose();
        },
      },
      {
        id: 'nav-env',
        group: 'Navigation',
        title: 'Coffre .env',
        subtitle: 'Variables chiffrées et matrice multi-environnements',
        icon: KeyRound,
        run: () => {
          onNavigate('env');
          onClose();
        },
      },
      {
        id: 'nav-runbooks',
        group: 'Navigation',
        title: 'Outils · Runbooks',
        subtitle: 'Commandes rapides copiables en un clic',
        icon: Terminal,
        run: () => {
          onOpenTools('runbooks');
          onClose();
        },
      },
      {
        id: 'nav-watchlist',
        group: 'Navigation',
        title: 'Outils · Veille & Rappels',
        subtitle: 'Expirations et échéances à suivre',
        icon: Bell,
        run: () => {
          onOpenTools('watchlist');
          onClose();
        },
      },
      ...runbooks.map((rb) => ({
        id: `rb-${rb.id}`,
        group: 'Commandes',
        title: rb.title,
        subtitle: rb.command,
        icon: Terminal,
        actionLabel: 'Copier',
        run: () => {
          onCopyText(rb.title, rb.command);
          onClose();
        },
      })),
      ...projects.map((p) => ({
        id: `proj-${p.id}`,
        group: 'Projets',
        title: p.name,
        subtitle: `${p.repo || p.localPath || 'Local'} · ${p.latestVersion || '—'}`,
        icon: FolderGit2,
        run: () => {
          onOpenProject(p.id, 'overview');
          onClose();
        },
      })),
      ...services.map((s) => ({
        id: `svc-${s.id}`,
        group: 'Services',
        title: s.name,
        subtitle: [s.url, s.port ? `:${s.port}` : null].filter(Boolean).join(' · '),
        icon: Globe,
        run: () => {
          onNavigate('services');
          onClose();
        },
      })),
      ...envVars.map((e) => ({
        id: `env-${e.id}`,
        group: 'Coffre .env',
        title: e.key,
        subtitle: `${e.scope} · ${e.configured ? 'Configurée' : 'Manquante'}${e.note ? ` · ${e.note}` : ''}`,
        icon: KeyRound,
        run: () => {
          onNavigate('env');
          onClose();
        },
      })),
    ];
    return list;
  }, [
    projects,
    envVars,
    services,
    runbooks,
    onClose,
    onNavigate,
    onOpenProject,
    onOpenTools,
    onCopyText,
    onSyncAll,
    onAuditAllDeps,
    onOpenLocalScanner,
    onOpenVaultModal,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries.slice(0, 12);
    return entries
      .filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.subtitle.toLowerCase().includes(q) ||
          e.group.toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [entries, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      e.preventDefault();
      filtered[activeIdx].run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/55 px-4 pt-[12vh] backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-lg border border-[var(--mr-border-default)] bg-[var(--mr-bg-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--mr-border-subtle)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--mr-text-tertiary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Aller à un projet, chercher une variable .env ou copier une commande…"
            className="w-full bg-transparent text-sm text-[var(--mr-text-primary)] outline-none placeholder:text-[var(--mr-text-tertiary)]"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-[var(--mr-text-tertiary)] hover:bg-[var(--mr-bg-sunken)] hover:text-[var(--mr-text-primary)]"
            aria-label="Fermer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto py-1.5">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-[var(--mr-text-secondary)]">
              Aucun résultat pour « {query} ».
            </p>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.run}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs transition-colors ${
                    selected
                      ? 'bg-[var(--mr-bg-sunken)] text-[var(--mr-text-primary)]'
                      : 'text-[var(--mr-text-secondary)]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--mr-text-tertiary)]" />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--mr-text-primary)]">
                        {item.title}
                      </p>
                      <p className="truncate font-mono text-[11px] text-[var(--mr-text-tertiary)]">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-[var(--mr-text-tertiary)]">
                    {item.actionLabel && <Copy className="h-3 w-3" />}
                    <span>{item.actionLabel ?? item.group}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--mr-border-subtle)] px-4 py-2 text-[11px] text-[var(--mr-text-tertiary)]">
          <span className="flex items-center gap-1.5">
            <Kbd size="sm">↑↓</Kbd> naviguer · <Kbd size="sm">Entrée</Kbd> ouvrir
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd size="sm">Échap</Kbd> fermer
          </span>
        </div>
      </div>
    </div>
  );
}
