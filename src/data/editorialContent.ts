import { Page } from '../types';

export const ALIF_SHEEN_AUTHOR = {
  slug: 'alif-sheen',
  path: '/author/alif-sheen',
  name: 'Alif Sheen',
  initials: 'AS',
  role: 'Founder & Chief Editor',
  organization: 'Alif News 24 · Alif Sheen Group',
  email: 'alifsheenshopping@gmail.com',
  bio: 'Alif Sheen is the Founder and Chief Editor of Alif News 24 (official1.online), operated by Alif Sheen Group. He oversees multi-edition newsroom coverage across the United States, United Kingdom, Canada, Australia, and the Global Desk, with a focus on verified reporting, clear context, and editorial transparency.',
  expertise: ['International News', 'Economy & Markets', 'Technology', 'Public Policy'],
};

export function isAlifSheenAuthor(name?: string | null): boolean {
  const n = String(name || '').toLowerCase().trim();
  if (!n) return true;
  return n.includes('alif sheen') || n === 'administrator' || n.includes('alif news 24');
}

export const BUILTIN_EDITORIAL_POLICY_PAGE: Page = {
  id: 'page-2',
  title: 'Editorial Policy & Fact-Checking Standards',
  slug: 'editorial-policy',
  template: 'default',
  status: 'published',
  showInMenu: false,
  showInFooter: true,
  seoTitle: 'Editorial Policy & Fact-Checking Standards',
  seoDescription:
    'Read Alif News 24 editorial independence guidelines, fact-checking workflow, AI-assisted drafting transparency, and journalistic standards.',
  content: `## Journalistic Independence
Alif News 24, published by Alif Sheen Group (https://www.official1.online), maintains strict separation between editorial decisions and advertising or commercial partnerships. Sponsored notices, advertisements, or affiliate placements never influence our news coverage, headline selection, or editorial conclusions.

## Verification & Fact-Checking Process
Before any story is published on Alif News 24, our editorial team follows a structured verification standard:
- Primary Source Confirmation: Claims, statistics, and market figures are cross-checked against official government releases, regulatory filings, company disclosures, or established wire reports.
- Clear Attribution: Quotes, projections, and third-party findings are explicitly attributed to their originating organization, publication, or spokesperson.
- Context & Balance: Developing stories clearly distinguish confirmed facts from ongoing investigations, official statements, or analyst commentary.

## Authorship & Editorial Oversight
Every article published on Alif News 24 carries a clear byline and publication date under the oversight of Chief Editor Alif Sheen and our editorial desk. We avoid sensationalism, clickbait framing, and unverified rumors.

## Use of AI-Assisted Editorial Tools
Alif News 24 may use automated research and drafting tools to monitor public trend signals and organize initial outlines. However, no automated output is published without human editorial review, fact-checking, rewriting for clarity, and explicit approval by a human editor.

## Corrections & Accountability
Accuracy is an ongoing commitment. If an error of fact, spelling, or attribution is discovered after publication, we follow our dedicated [Corrections Policy](/page/corrections-policy). Readers may contact the editorial desk directly at alifsheenshopping@gmail.com.`,
  updatedAt: '2026-12-23',
};

export const BUILTIN_CORRECTIONS_POLICY_PAGE: Page = {
  id: 'page-13',
  title: 'Corrections Policy — Alif News 24',
  slug: 'corrections-policy',
  template: 'default',
  status: 'published',
  showInMenu: false,
  showInFooter: true,
  seoTitle: 'Corrections Policy',
  seoDescription:
    'How Alif News 24 handles factual corrections, clarifications, updates, and reader error reports transparently across all editions.',
  content: `## Our Commitment to Accuracy
At Alif News 24 (Alif Sheen Group), we strive to publish accurate, well-sourced reporting on every edition—USA, UK, Canada, Australia, and Global. When mistakes occur, we take responsibility and correct them openly and promptly.

## Types of Updates We Publish
- **Corrections:** When a published article contains a factual error—such as an incorrect name, date, figure, quote, or attribution—we fix the text directly and add a brief correction note explaining what was changed and when.
- **Clarifications:** When wording is factually accurate but could be misinterpreted or lacks essential context, we clarify the passage to prevent reader confusion.
- **Updates:** For developing news stories, we add new verified facts as they emerge and update the article's "Updated" timestamp so readers know they are reading the latest report.
- **Retractions:** If a story is found to be fundamentally inaccurate or unsubstantiated after review, we retract the report with a clear editorial explanation rather than silently deleting it.

## How to Report an Error
If you spot a factual inaccuracy or outdated detail in any article on https://www.official1.online, please contact our newsroom:
- Email: alifsheenshopping@gmail.com
- Subject line: Correction Request — [Article Headline]
- Please include the exact article URL, the specific statement in question, and a credible source or supporting detail when available.

## Review Timeline
Our editorial desk reviews every correction request promptly. Minor typographical fixes are corrected as soon as verified, and substantive factual corrections are investigated and addressed as quickly as possible—typically within 24 to 48 hours.

## Preservation & Transparency
Substantive corrections are noted clearly for readers. We never quietly alter a key fact in a published report to obscure an earlier error. For more about our sourcing and verification standards, read our [Editorial Policy](/page/editorial-policy).`,
  updatedAt: '2026-12-23',
};

export const BUILTIN_POLICY_PAGES_BY_SLUG: Record<string, Page> = {
  'editorial-policy': BUILTIN_EDITORIAL_POLICY_PAGE,
  'corrections-policy': BUILTIN_CORRECTIONS_POLICY_PAGE,
};
