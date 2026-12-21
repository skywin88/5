import type { MetadataRoute } from "next";

import { fetchPublicSeo, resolveCanonicalOrigin } from "@/lib/seo";

export const dynamic = "force-dynamic";

type RobotsRule = {
  userAgent: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
  crawlDelay?: number;
};

interface MutableRuleGroup {
  userAgents: string[];
  allow: string[];
  disallow: string[];
  crawlDelay?: number;
  hasDirectives: boolean;
}

function ensureDisallowedPath(rule: RobotsRule, path: string): RobotsRule {
  const existing = rule.disallow;
  if (!existing) {
    return { ...rule, disallow: path };
  }
  if (Array.isArray(existing)) {
    return existing.includes(path) ? rule : { ...rule, disallow: [...existing, path] };
  }
  return existing === path ? rule : { ...rule, disallow: [existing, path] };
}

const ADULT_PRIVATE_DISALLOW_PATHS = [
  "/phim18/dang-video",
  "/phim18/tai-khoan",
  "/phim18/xem-chung",
  "/phim18/ban-be",
  "/phim18/lich-su",
  "/phim18/da-luu",
];

function enforceAdultDisallow(rules: RobotsRule[], allowAdultIndexing: boolean): RobotsRule[] {
  let hasWildcardGroup = false;
  const targets = allowAdultIndexing ? ADULT_PRIVATE_DISALLOW_PATHS : ["/phim18"];
  const updated = rules.map((rule) => {
    const isWildcard = Array.isArray(rule.userAgent)
      ? rule.userAgent.includes("*")
      : rule.userAgent === "*";
    if (!isWildcard) {
      return rule;
    }
    hasWildcardGroup = true;
    let next = rule;
    for (const p of targets) {
      next = ensureDisallowedPath(next, p);
    }
    return next;
  });
  if (!hasWildcardGroup) {
    updated.push({ userAgent: "*", disallow: targets.length === 1 ? targets[0] : targets });
  }
  return updated;
}

export function buildRobotsConfig(
  rawCustomRobotsTxt: string,
  defaultSitemap: string,
  allowAdultIndexing = true,
): MetadataRoute.Robots {
  const defaultDisallow = allowAdultIndexing
    ? ["/admin", "/api/", ...ADULT_PRIVATE_DISALLOW_PATHS]
    : ["/admin", "/api/", "/phim18"];
  if (!rawCustomRobotsTxt || !rawCustomRobotsTxt.trim()) {
    return {
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: defaultDisallow,
      },
      sitemap: defaultSitemap,
    };
  }
  return parseCustomRobotsTxt(rawCustomRobotsTxt, defaultSitemap, allowAdultIndexing);
}

function parseCustomRobotsTxt(
  rawText: string,
  defaultSitemap: string,
  allowAdultIndexing: boolean,
): MetadataRoute.Robots {
  const groups: MutableRuleGroup[] = [];
  const sitemaps: string[] = [];
  let host: string | undefined;
  let current: MutableRuleGroup | null = null;

  const lines = rawText.split(/\r?\n/);
  for (const rawLine of lines) {
    const cleanLine = rawLine.replace(/(^|\s)#.*$/, "").trim();
    if (!cleanLine) continue;

    const colonIndex = cleanLine.indexOf(":");
    if (colonIndex <= 0) continue;

    const directive = cleanLine.slice(0, colonIndex).trim().toLowerCase();
    const value = cleanLine.slice(colonIndex + 1).trim();

    if (directive === "user-agent") {
      const agent = value || "*";
      if (current && !current.hasDirectives) {
        current.userAgents.push(agent);
      } else {
        current = {
          userAgents: [agent],
          allow: [],
          disallow: [],
          hasDirectives: false,
        };
        groups.push(current);
      }
      continue;
    }

    if (directive === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }

    if (directive === "host") {
      if (value) host = value;
      continue;
    }

    if (!current) {
      current = {
        userAgents: ["*"],
        allow: [],
        disallow: [],
        hasDirectives: false,
      };
      groups.push(current);
    }

    if (directive === "allow") {
      current.hasDirectives = true;
      if (value) current.allow.push(value);
    } else if (directive === "disallow") {
      current.hasDirectives = true;
      current.disallow.push(value);
    } else if (directive === "crawl-delay") {
      const delay = Number.parseFloat(value);
      if (Number.isFinite(delay) && delay >= 0) {
        current.hasDirectives = true;
        current.crawlDelay = delay;
      }
    }
  }

  const rules: RobotsRule[] = groups
    .filter((group) => group.userAgents.length > 0)
    .map((group) => {
      const rule: RobotsRule = {
        userAgent: group.userAgents.length === 1 ? group.userAgents[0] : group.userAgents,
      };
      if (group.allow.length > 0) {
        rule.allow = group.allow.length === 1 ? group.allow[0] : group.allow;
      }
      if (group.disallow.length > 0) {
        rule.disallow = group.disallow.length === 1 ? group.disallow[0] : group.disallow;
      }
      if (group.crawlDelay !== undefined) {
        rule.crawlDelay = group.crawlDelay;
      }
      return rule;
    });

  if (rules.length === 0) {
    return {
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: allowAdultIndexing
          ? ["/admin", "/api/", ...ADULT_PRIVATE_DISALLOW_PATHS]
          : ["/admin", "/api/", "/phim18"],
      },
      sitemap: sitemaps.length > 0 ? (sitemaps.length === 1 ? sitemaps[0] : sitemaps) : defaultSitemap,
      ...(host ? { host } : {}),
    };
  }

  const enforced = enforceAdultDisallow(rules, allowAdultIndexing);
  return {
    rules: enforced.length === 1 ? enforced[0] : enforced,
    sitemap: sitemaps.length > 0 ? (sitemaps.length === 1 ? sitemaps[0] : sitemaps) : defaultSitemap,
    ...(host ? { host } : {}),
  };
}

export default async function robots(): Promise<MetadataRoute.Robots> {
  const seo = await fetchPublicSeo();
  const base = resolveCanonicalOrigin(seo.canonicalBaseUrl);
  const defaultSitemap = `${base}/sitemap.xml`;

  return buildRobotsConfig(seo.customRobotsTxt, defaultSitemap, seo.allowAdultIndexing);
}
