const MODRINTH_API_BASE = 'https://api.modrinth.com/v2';

export interface ModrinthVersionSummary {
  versionNumber: string;
  name: string;
  datePublished: string;
  gameVersions: string[];
  loaders: string[];
  projectUrl: string;
}

export interface ModrinthSearchHit {
  slug: string;
  title: string;
  description: string;
  latestVersion?: string;
}

export function extractModrinthSlug(input?: string): string | null {
  if (!input) return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = /modrinth\.com\/(?:mod|plugin|datapack|shader|resourcepack|modpack|project)\/([A-Za-z0-9_-]+)/i.exec(
    trimmed
  );
  if (urlMatch) return urlMatch[1];

  if (/^[A-Za-z0-9_-]{2,64}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export async function fetchModrinthLatestVersion(
  slugOrUrl: string,
  options?: { gameVersion?: string; loader?: string }
): Promise<{ data?: ModrinthVersionSummary; error?: string }> {
  const slug = extractModrinthSlug(slugOrUrl);
  if (!slug) {
    return { error: 'Slug ou URL Modrinth invalide.' };
  }

  const params = new URLSearchParams();
  if (options?.loader && options.loader.trim()) {
    params.set('loaders', JSON.stringify([options.loader.trim().toLowerCase()]));
  }
  if (options?.gameVersion && options.gameVersion.trim()) {
    params.set('game_versions', JSON.stringify([options.gameVersion.trim()]));
  }

  const qs = params.toString();
  const url = `${MODRINTH_API_BASE}/project/${encodeURIComponent(slug)}/version${qs ? `?${qs}` : ''}`;

  try {
    let res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) {
      if (res.status === 404) {
        return { error: `Projet Modrinth "${slug}" introuvable.` };
      }
      return { error: `Erreur Modrinth (${res.status}).` };
    }

    let versions = (await res.json()) as Array<{
      version_number: string;
      name: string;
      date_published: string;
      game_versions?: string[];
      loaders?: string[];
    }>;

    // If filtered query returned empty, retry unfiltered so user sees latest available + incompatibility notice
    if (versions.length === 0 && qs) {
      res = await fetch(`${MODRINTH_API_BASE}/project/${encodeURIComponent(slug)}/version`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        versions = (await res.json()) as typeof versions;
      }
    }

    if (!Array.isArray(versions) || versions.length === 0) {
      return { error: `Aucune version publiée trouvée sur Modrinth pour "${slug}".` };
    }

    const latest = versions[0];
    return {
      data: {
        versionNumber: latest.version_number,
        name: latest.name || latest.version_number,
        datePublished: latest.date_published,
        gameVersions: latest.game_versions ?? [],
        loaders: latest.loaders ?? [],
        projectUrl: `https://modrinth.com/mod/${slug}`,
      },
    };
  } catch {
    return { error: 'Impossible de joindre api.modrinth.com.' };
  }
}

export async function searchModrinthProjects(
  query: string
): Promise<{ hits: ModrinthSearchHit[]; error?: string }> {
  const q = query.trim();
  if (q.length < 2) return { hits: [] };
  try {
    const res = await fetch(
      `${MODRINTH_API_BASE}/search?query=${encodeURIComponent(q)}&limit=6`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return { hits: [], error: `Erreur Modrinth (${res.status}).` };
    const data = (await res.json()) as {
      hits?: Array<{ slug: string; title: string; description: string; latest_version?: string }>;
    };
    return {
      hits: (data.hits ?? []).map((h) => ({
        slug: h.slug,
        title: h.title,
        description: h.description,
        latestVersion: h.latest_version,
      })),
    };
  } catch {
    return { hits: [], error: 'Recherche Modrinth indisponible.' };
  }
}
