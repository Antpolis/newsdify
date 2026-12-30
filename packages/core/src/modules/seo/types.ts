export const SEO_NAMESPACE = "seo" as const;

export interface SeoRobotsDirectives {
  noindex: boolean;
  nofollow: boolean;
}

export interface SeoTitleTemplates {
  home: string;
  article: string;
  page: string;
  term: string;
}

export interface SeoIdentity {
  type: "Organization" | "Person";
  name: string;
  logoUrl?: string;
  url?: string;
}

export interface SeoGlobalSettings {
  titleSeparator: string;
  titleTemplates: SeoTitleTemplates;
  defaultOgImage?: string;
  defaultRobots: SeoRobotsDirectives;
  robotsTxt?: string;
  identity: SeoIdentity;
}

export type SeoTwitterCard = "summary" | "summary_large_image";

export interface SeoEntityMeta {
  title?: string;
  description?: string;
  canonicalUrl?: string;
  robots?: SeoRobotsDirectives;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  twitterCard?: SeoTwitterCard;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  focusKeyword?: string;
}

export interface SeoAlternateLink {
  hreflang: string;
  href: string;
}

export interface SeoSitemapEntry {
  loc: string;
  lastmod?: string;
  changefreq?: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never";
  priority?: number;
  alternates?: SeoAlternateLink[];
}

export const DEFAULT_ROBOTS_TXT = `User-agent: *
Disallow: /admin/
Disallow: /api/
`;

export const DEFAULT_SEO_SETTINGS: SeoGlobalSettings = {
  titleSeparator: "|",
  titleTemplates: {
    home: "%%sitename%% %%sep%% %%tagline%%",
    article: "%%title%% %%sep%% %%sitename%%",
    page: "%%title%% %%sep%% %%sitename%%",
    term: "%%title%% %%page%% %%sep%% %%sitename%%"
  },
  defaultRobots: {
    noindex: false,
    nofollow: false
  },
  robotsTxt: DEFAULT_ROBOTS_TXT,
  identity: {
    type: "Organization",
    name: ""
  }
};
