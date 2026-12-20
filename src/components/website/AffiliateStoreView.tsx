import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Search,
  ShoppingBag,
  Info,
  Plus,
  Share2,
  Check,
  Copy,
  ChevronRight,
  Tag,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import { AffiliateProduct } from '../../types';
import { db } from '../../services/db';
import {
  buildAmazonAffiliateUrl,
  calculateSavingsPercent,
  findAffiliateProductByParam,
  getAffiliateProductPath,
} from '../../utils/affiliateUrl';
import { toast } from '../../services/toast';
import firebaseConfig from '../../../firebase-applet-config.json';

function readRestStr(fields: Record<string, any> | undefined, key: string): string {
  return fields?.[key]?.stringValue ? String(fields[key].stringValue) : '';
}

function readRestNum(fields: Record<string, any> | undefined, key: string): number {
  const val = fields?.[key];
  if (!val) return 0;
  if (val.doubleValue !== undefined) return Number(val.doubleValue) || 0;
  if (val.integerValue !== undefined) return Number(val.integerValue) || 0;
  return 0;
}

function readRestBool(fields: Record<string, any> | undefined, key: string): boolean {
  return Boolean(fields?.[key]?.booleanValue);
}

async function fetchPublishedAffiliatesViaRest(): Promise<AffiliateProduct[]> {
  try {
    const projectId = firebaseConfig.projectId;
    const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
    const apiKey = firebaseConfig.apiKey;
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents:runQuery?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'affiliate_products' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          limit: 60,
        },
      }),
    });
    if (!res.ok) return [];
    const rows: any[] = await res.json();
    return rows
      .filter((r) => r && r.document && r.document.fields)
      .map((r) => {
        const f = r.document.fields as Record<string, any>;
        const ratingNum = readRestNum(f, 'rating');
        const reviewNum = readRestNum(f, 'reviewCount');
        const docName: string = String(r.document.name || '');
        const fallbackId = docName.split('/').pop() || '';
        return {
          id: readRestStr(f, 'id') || fallbackId,
          title: readRestStr(f, 'title') || 'Amazon Product',
          description: readRestStr(f, 'description'),
          amazonUrl: readRestStr(f, 'amazonUrl'),
          imageUrl: readRestStr(f, 'imageUrl'),
          category: readRestStr(f, 'category') || 'Recommended Gear',
          brand: readRestStr(f, 'brand'),
          price: readRestStr(f, 'price'),
          originalPrice: readRestStr(f, 'originalPrice'),
          badgeText: readRestStr(f, 'badgeText'),
          asin: readRestStr(f, 'asin'),
          rating: ratingNum > 0 ? Math.min(5, ratingNum) : undefined,
          reviewCount: reviewNum > 0 ? Math.round(reviewNum) : undefined,
          isFeatured: readRestBool(f, 'isFeatured'),
          status: 'published' as const,
          clicks: Math.max(0, Math.round(readRestNum(f, 'clicks'))),
          sortOrder: readRestNum(f, 'sortOrder'),
          createdAt: readRestStr(f, 'createdAt'),
          updatedAt: readRestStr(f, 'updatedAt'),
        };
      })
      .filter((p) => Boolean(p.id && p.amazonUrl));
  } catch {
    return [];
  }
}

function stripMarkdownPreview(raw: string): string {
  return String(raw || '')
    .replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
    .replace(/^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/#{1,6}\s*/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderInlineMarkdownNodes(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let keyIdx = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > lastIndex) {
      parts.push(text.slice(lastIndex, m.index));
    }
    const token = m[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${keyIdx++}`} className="font-bold text-slate-900 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={`i-${keyIdx++}`}>{token.slice(1, -1)}</em>);
    }
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : [text];
}

const isMdTableLine = (line: string) => {
  const t = line.trim();
  return t.startsWith('|') && t.endsWith('|') && t.indexOf('|', 1) !== -1;
};

const isMdTableSep = (line: string) => /^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(line.trim());

const parseMdTableRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

const ProductMarkdownDetails: React.FC<{ content: string }> = ({ content }) => {
  const blocks = String(content || '')
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/\n\s*\n+/)
    .filter(Boolean);

  if (blocks.length === 0) return null;

  return (
    <div className="space-y-4 text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed">
      {blocks.map((block, bIdx) => {
        const lines = block
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        if (lines.length === 0) return null;

        // Markdown table
        if (lines.length >= 2 && lines.every(isMdTableLine)) {
          const dataRows = lines.filter((l) => !isMdTableSep(l)).map(parseMdTableRow);
          if (dataRows.length === 0) return null;
          const [head, ...body] = dataRows;
          return (
            <div
              key={bIdx}
              className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 my-4"
            >
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-700">
                    {head.map((cell, ci) => (
                      <th
                        key={ci}
                        className="px-4 py-2.5 font-extrabold text-slate-900 dark:text-white"
                      >
                        {renderInlineMarkdownNodes(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                {body.length > 0 && (
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {body.map((row, ri) => (
                      <tr key={ri} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                            {renderInlineMarkdownNodes(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          );
        }

        // Heading lines + optional trailing lines inside same block
        const firstHeadingMatch = lines[0].match(/^(#{1,4})\s+(.+)$/);
        if (firstHeadingMatch) {
          const restLines = lines.slice(1);
          const headingText = firstHeadingMatch[2].replace(/\*\*/g, '').trim();
          return (
            <div key={bIdx} className="space-y-2.5 pt-2">
              <h3 className="font-['Playfair_Display',Georgia,serif] text-lg font-extrabold text-slate-950 dark:text-white">
                {headingText}
              </h3>
              {restLines.length > 0 && <ProductMarkdownDetails content={restLines.join('\n\n')} />}
            </div>
          );
        }

        // Bullet or numbered lists
        if (lines.every((l) => /^([-*•]\s+|\d+[.)]\s+)/.test(l))) {
          const ordered = /^\d+[.)]\s+/.test(lines[0]);
          const ListTag = ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={bIdx}
              className={`${
                ordered ? 'list-decimal' : 'list-disc'
              } pl-5 space-y-1.5 text-slate-700 dark:text-slate-300`}
            >
              {lines.map((line, li) => (
                <li key={li}>
                  {renderInlineMarkdownNodes(line.replace(/^([-*•]\s+|\d+[.)]\s+)/, '').trim())}
                </li>
              ))}
            </ListTag>
          );
        }

        // Blockquote
        if (lines.every((l) => l.startsWith('> '))) {
          return (
            <blockquote
              key={bIdx}
              className="border-l-4 border-amber-500 pl-4 py-1 italic text-slate-600 dark:text-slate-300"
            >
              {renderInlineMarkdownNodes(lines.map((l) => l.slice(2).trim()).join(' '))}
            </blockquote>
          );
        }

        return (
          <p key={bIdx}>
            {renderInlineMarkdownNodes(lines.join(' '))}
          </p>
        );
      })}
    </div>
  );
};

interface AffiliateStoreViewProps {
  products: AffiliateProduct[];
  amazonAffiliateTag?: string;
  selectedProductSlug?: string | null;
  onSelectProduct: (product: AffiliateProduct) => void;
  onBackToStore: () => void;
  onBackHome: () => void;
  isAdminAuthenticated?: boolean;
  onOpenAdminAffiliate?: () => void;
}

const ProductCardImage: React.FC<{ src?: string; alt: string; className?: string }> = ({
  src,
  alt,
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-amber-50/70 dark:from-slate-800 dark:via-slate-800 dark:to-slate-900 p-6 text-center">
        <ShoppingBag className="w-10 h-10 text-amber-600/70 dark:text-amber-400/70 mb-2" />
        <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 line-clamp-2 max-w-[85%]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className={`w-full h-full object-contain p-4 group-hover:scale-103 transition-transform duration-300 ${className}`}
    />
  );
};

const RatingStarsRow: React.FC<{
  rating?: number;
  reviewCount?: number;
  size?: 'sm' | 'md';
}> = ({ rating, reviewCount, size = 'sm' }) => {
  const cleanRating =
    rating !== undefined && Number.isFinite(Number(rating)) && Number(rating) > 0
      ? Math.min(5, Math.max(0, Number(rating)))
      : 0;
  const cleanCount =
    reviewCount !== undefined && Number.isFinite(Number(reviewCount)) && Number(reviewCount) > 0
      ? Math.round(Number(reviewCount))
      : 0;

  if (cleanRating <= 0 && cleanCount <= 0) return null;

  const starCls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        className="flex items-center gap-0.5"
        aria-label={cleanRating > 0 ? `${cleanRating.toFixed(1)} out of 5 stars` : 'Customer reviews'}
      >
        {[1, 2, 3, 4, 5].map((starIdx) => {
          const fillRatio = cleanRating > 0 ? Math.min(1, Math.max(0, cleanRating - (starIdx - 1))) : 0;
          const widthCls =
            fillRatio >= 0.75 ? 'w-full' : fillRatio >= 0.25 ? 'w-1/2' : 'w-0';
          return (
            <span key={starIdx} className={`relative inline-block ${starCls}`}>
              <Star className={`${starCls} text-slate-300 dark:text-slate-600`} />
              {fillRatio >= 0.25 && (
                <span className={`absolute inset-y-0 left-0 overflow-hidden ${widthCls}`}>
                  <Star className={`${starCls} fill-amber-400 text-amber-500`} />
                </span>
              )}
            </span>
          );
        })}
      </div>
      {cleanRating > 0 && (
        <span
          className={`${
            size === 'md' ? 'text-xs' : 'text-[11px]'
          } font-extrabold text-slate-900 dark:text-white tabular-nums`}
        >
          {cleanRating.toFixed(1)}
        </span>
      )}
      {cleanCount > 0 && (
        <span
          className={`${
            size === 'md' ? 'text-xs' : 'text-[11px]'
          } font-semibold text-slate-500 dark:text-slate-400 tabular-nums`}
        >
          ({cleanCount.toLocaleString()} {cleanCount === 1 ? 'review' : 'reviews'})
        </span>
      )}
    </div>
  );
};

export const AffiliateStoreView: React.FC<AffiliateStoreViewProps> = ({
  products,
  amazonAffiliateTag,
  selectedProductSlug,
  onSelectProduct,
  onBackToStore,
  onBackHome,
  isAdminAuthenticated,
  onOpenAdminAffiliate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [restChecked, setRestChecked] = useState<boolean>(false);
  const [syncTimedOut, setSyncTimedOut] = useState<boolean>(false);

  const publishedProducts = products.filter((p) => p.status === 'published');

  const activeProduct = selectedProductSlug
    ? findAffiliateProductByParam(publishedProducts, selectedProductSlug) ||
      (isAdminAuthenticated ? findAffiliateProductByParam(products, selectedProductSlug) : undefined)
    : undefined;

  useEffect(() => {
    if (activeProduct || (!selectedProductSlug && publishedProducts.length > 0)) {
      setRestChecked(true);
      setSyncTimedOut(true);
      return;
    }

    let cancelled = false;
    setRestChecked(false);
    setSyncTimedOut(false);

    let quotaBlocked = false;
    try {
      const until = Number(window.localStorage.getItem('alif_fb_quota_backoff_until') || 0);
      quotaBlocked = Number.isFinite(until) && Date.now() < until;
    } catch {
      quotaBlocked = false;
    }
    if (quotaBlocked) {
      setRestChecked(true);
      setSyncTimedOut(true);
      return;
    }

    fetchPublishedAffiliatesViaRest().then((fetched) => {
      if (cancelled) return;
      if (fetched.length > 0) {
        db.mergeAffiliateProductsFromRest(fetched);
      }
      setRestChecked(true);
    });

    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) setSyncTimedOut(true);
    }, 8000);

    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
    };
  }, [selectedProductSlug, Boolean(activeProduct)]);

  const waitingInitialSync = Boolean(
    selectedProductSlug &&
      !activeProduct &&
      (!restChecked || (!db.isAffiliateSyncReady() && !syncTimedOut))
  );

  const categories = [
    'All',
    ...Array.from(new Set(publishedProducts.map((p) => p.category).filter(Boolean))),
  ];

  const filteredProducts = publishedProducts.filter((p) => {
    if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleProductClick = (id: string) => {
    db.incrementAffiliateClick(id);
  };

  const getAbsoluteUrl = (path: string) => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${path}`;
    }
    return `https://www.official1.online${path}`;
  };

  const handleShareTarget = async (opts: {
    key: string;
    title: string;
    text: string;
    path: string;
    preferCopyOnly?: boolean;
  }) => {
    const shareUrl = getAbsoluteUrl(opts.path);
    if (!opts.preferCopyOnly && typeof navigator !== 'undefined' && (navigator as any).share) {
      try {
        await (navigator as any).share({
          title: opts.title,
          text: opts.text,
          url: shareUrl,
        });
        return;
      } catch {
        // User dismissed native share or browser blocked -> fall back to copy
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedKey(opts.key);
        toast.success('শেয়ার লিংক কপি হয়েছে! এখন WhatsApp, Facebook বা যেকোনো জায়গায় পেস্ট করতে পারবেন।');
        window.setTimeout(() => {
          setCopiedKey((prev) => (prev === opts.key ? null : prev));
        }, 2400);
        return;
      } catch {
        // Fallback below
      }
    }

    toast.info(`Share link: ${shareUrl}`);
  };

  // =========================================================================
  // VIEW A: DEDICATED PRODUCT DETAIL PAGE (/affiliated-produts/:slug)
  // =========================================================================
  if (selectedProductSlug) {
    if (!activeProduct && waitingInitialSync) {
      return (
        <div className="max-w-4xl mx-auto py-8 space-y-6 animate-pulse">
          <div className="h-4 w-44 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-8">
            <div className="md:col-span-5 aspect-4/3 bg-slate-200 dark:bg-slate-800 rounded-xl" />
            <div className="md:col-span-7 space-y-4">
              <div className="h-4 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-8 w-5/6 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-6 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-12 w-full bg-slate-200 dark:bg-slate-800 rounded-xl" />
            </div>
          </div>
        </div>
      );
    }

    if (!activeProduct) {
      return (
        <div className="max-w-3xl mx-auto py-12">
          <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4">
            <ShoppingBag className="w-10 h-10 text-amber-600/80 mx-auto" />
            <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl font-extrabold text-slate-950 dark:text-white">
              Product Not Found
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              This Amazon recommendation may have been moved or updated. Browse all active curated picks on our storefront.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onBackToStore}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>All Amazon Products</span>
              </button>
              <button
                type="button"
                onClick={onBackHome}
                className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                <span>Frontpage</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    const detailPath = getAffiliateProductPath(activeProduct);
    const shareUrl = getAbsoluteUrl(detailPath);
    const targetHref = buildAmazonAffiliateUrl(activeProduct.amazonUrl, amazonAffiliateTag);
    const savingsPct = calculateSavingsPercent(activeProduct.price, activeProduct.originalPrice);
    const cleanShareExcerpt = stripMarkdownPreview(activeProduct.description || '');

    const relatedProducts = publishedProducts
      .filter((p) => p.id !== activeProduct.id)
      .sort((a, b) => {
        const aSameCat = a.category === activeProduct.category ? 1 : 0;
        const bSameCat = b.category === activeProduct.category ? 1 : 0;
        return bSameCat - aSameCat;
      })
      .slice(0, 3);

    return (
      <div className="max-w-4xl mx-auto space-y-8">
        {/* Top Bar Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>All Amazon Products</span>
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer transition-colors"
            >
              Back to Frontpage
            </button>
          </div>

          {isAdminAuthenticated && onOpenAdminAffiliate && (
            <button
              type="button"
              onClick={onOpenAdminAffiliate}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Manage Products</span>
            </button>
          )}
        </div>

        {/* Main Product Detail Card */}
        <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
          {/* Breadcrumb */}
          <div className="px-5 sm:px-8 pt-5 pb-2">
            <nav
              aria-label="Breadcrumb"
              className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500"
            >
              <button
                type="button"
                onClick={onBackHome}
                className="hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
              >
                Home
              </button>
              <ChevronRight className="w-3 h-3 opacity-60" />
              <button
                type="button"
                onClick={onBackToStore}
                className="hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
              >
                Amazon Products
              </button>
              <ChevronRight className="w-3 h-3 opacity-60" />
              <span className="text-slate-500 dark:text-slate-400">{activeProduct.category}</span>
              <ChevronRight className="w-3 h-3 opacity-60" />
              <span className="text-slate-700 dark:text-slate-200 font-semibold truncate max-w-[240px]">
                {activeProduct.title}
              </span>
            </nav>
          </div>

          {/* 2-Column Hero Stage */}
          <div className="p-5 sm:p-8 grid grid-cols-1 md:grid-cols-12 gap-6 sm:gap-8 items-start">
            {/* Image Box */}
            <div className="md:col-span-5">
              <div className="aspect-square sm:aspect-4/3 md:aspect-square rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 overflow-hidden flex items-center justify-center">
                <ProductCardImage src={activeProduct.imageUrl} alt={activeProduct.title} />
              </div>
            </div>

            {/* Product Summary, Pricing, CTA & Share Controls */}
            <div className="md:col-span-7 space-y-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-bold uppercase tracking-wider">
                  <span className="text-amber-700 dark:text-amber-400">
                    {activeProduct.category}
                  </span>
                  {activeProduct.brand && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{activeProduct.brand}</span>
                    </>
                  )}
                  {(activeProduct.badgeText || activeProduct.isFeatured) && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {activeProduct.badgeText || 'Featured Pick'}
                      </span>
                    </>
                  )}
                </div>

                <h1 className="font-['Playfair_Display',Georgia,serif] text-2xl sm:text-3xl font-extrabold leading-[1.2] text-slate-950 dark:text-white">
                  {activeProduct.title}
                </h1>

                <RatingStarsRow
                  rating={activeProduct.rating}
                  reviewCount={activeProduct.reviewCount}
                  size="md"
                />

                {activeProduct.asin && (
                  <p className="text-[11px] font-mono text-slate-400 dark:text-slate-500">
                    Amazon ASIN: {activeProduct.asin}
                  </p>
                )}
              </div>

              {/* Price Strip */}
              {(activeProduct.price || activeProduct.originalPrice) && (
                <div className="flex flex-wrap items-baseline gap-3 py-3.5 border-y border-slate-100 dark:border-slate-800">
                  {activeProduct.price && (
                    <span className="text-3xl font-black text-slate-950 dark:text-white tabular-nums">
                      {activeProduct.price}
                    </span>
                  )}
                  {activeProduct.originalPrice && (
                    <span className="text-sm text-slate-400 line-through tabular-nums">
                      {activeProduct.originalPrice}
                    </span>
                  )}
                  {savingsPct !== null && (
                    <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      Save {savingsPct}%
                    </span>
                  )}
                </div>
              )}

              {/* Primary Amazon CTA */}
              <div className="space-y-2.5">
                <a
                  href={targetHref}
                  target="_blank"
                  rel="nofollow sponsored noopener noreferrer"
                  onClick={() => handleProductClick(activeProduct.id)}
                  className="min-h-[48px] w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-sm tracking-wide shadow-xs transition-colors"
                >
                  <span>Buy / View on Amazon</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Opens official Amazon checkout &amp; verified product listing in a new tab.</span>
                </p>
              </div>

              {/* Share This Product Controls */}
              <div className="pt-2 space-y-2">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  Share This Product
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleShareTarget({
                        key: `detail-${activeProduct.id}`,
                        title: activeProduct.title,
                        text:
                          cleanShareExcerpt ||
                          `Check out ${activeProduct.title} on Alif News 24`,
                        path: detailPath,
                      })
                    }
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      handleShareTarget({
                        key: `copy-${activeProduct.id}`,
                        title: activeProduct.title,
                        text: activeProduct.title,
                        path: detailPath,
                        preferCopyOnly: true,
                      })
                    }
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer transition-colors"
                  >
                    {copiedKey === `copy-${activeProduct.id}` ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700 dark:text-emerald-400">Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>

                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `${activeProduct.title}${activeProduct.price ? ` (${activeProduct.price})` : ''} — ${shareUrl}`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-bold transition-colors"
                  >
                    WhatsApp
                  </a>

                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100 dark:hover:bg-sky-950/60 text-sky-800 dark:text-sky-300 text-xs font-bold transition-colors"
                  >
                    Facebook
                  </a>

                  <a
                    href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                      activeProduct.title
                    )}&url=${encodeURIComponent(shareUrl)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold transition-colors"
                  >
                    X / Twitter
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Full Product Details & Editorial Description */}
          <div className="border-t border-slate-100 dark:border-slate-800 p-5 sm:p-8 space-y-6">
            <div className="space-y-3">
              <h2 className="font-['Playfair_Display',Georgia,serif] text-xl font-extrabold text-slate-950 dark:text-white flex items-center gap-2">
                <Tag className="w-4 h-4 text-amber-600" />
                <span>Product Details &amp; Editorial Overview</span>
              </h2>

              {activeProduct.description?.trim() ? (
                <ProductMarkdownDetails content={activeProduct.description} />
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  {activeProduct.title} is handpicked by the Alif News 24 editorial desk under{' '}
                  <strong>{activeProduct.category}</strong>. Click &ldquo;Buy / View on Amazon&rdquo; above to inspect full technical specifications, customer ratings, and live delivery options directly on Amazon.
                </p>
              )}
            </div>

            {/* Key Product Information Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Category</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                  {activeProduct.category}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Brand</p>
                <p className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                  {activeProduct.brand || 'Official Brand'}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Reference ID</p>
                <p className="text-xs font-mono font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                  {activeProduct.asin || 'Amazon Listed'}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Merchant</p>
                <p className="text-xs font-bold text-amber-700 dark:text-amber-400 mt-0.5">
                  Amazon Official
                </p>
              </div>
            </div>

            {/* FTC Affiliate Disclosure */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
              <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-slate-800 dark:text-slate-200">Affiliate Disclosure:</strong> As an Amazon Associate, Alif News 24 earns from qualifying purchases at no additional cost to you. Prices and availability are accurate as of the time posted and may vary on Amazon.
              </p>
            </div>
          </div>
        </article>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-['Playfair_Display',Georgia,serif] text-xl font-extrabold text-slate-950 dark:text-white">
                More Recommended Products
              </h2>
              <button
                type="button"
                onClick={onBackToStore}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
              >
                View all →
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {relatedProducts.map((rel) => {
                const relPath = getAffiliateProductPath(rel);
                return (
                  <a
                    key={rel.id}
                    href={relPath}
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectProduct(rel);
                    }}
                    className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-amber-400 dark:hover:border-amber-600 transition-colors flex flex-col justify-between"
                  >
                    <div>
                      <div className="aspect-4/3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 overflow-hidden">
                        <ProductCardImage src={rel.imageUrl} alt={rel.title} />
                      </div>
                      <div className="p-4 space-y-1.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                          {rel.category}
                        </p>
                        <h3 className="text-sm font-bold text-slate-950 dark:text-white line-clamp-2 group-hover:text-amber-700 dark:group-hover:text-amber-400 transition-colors">
                          {rel.title}
                        </h3>
                      </div>
                    </div>
                    {rel.price && (
                      <div className="px-4 pb-4 pt-1 flex items-baseline gap-2">
                        <span className="text-sm font-extrabold text-slate-950 dark:text-white tabular-nums">
                          {rel.price}
                        </span>
                        {rel.originalPrice && (
                          <span className="text-[11px] text-slate-400 line-through tabular-nums">
                            {rel.originalPrice}
                          </span>
                        )}
                      </div>
                    )}
                  </a>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW B: STOREFRONT CATALOG GRID (/affiliated-produts)
  // =========================================================================
  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Top Navigation, Share Storefront & Admin Quick Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Frontpage</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              handleShareTarget({
                key: 'storefront',
                title: 'Curated Amazon Products — Alif News 24',
                text: 'Check out curated Amazon products and gear recommended by Alif News 24.',
                path: '/affiliated-produts',
              })
            }
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors"
          >
            {copiedKey === 'storefront' ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Store Link Copied</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5" />
                <span>Share Store</span>
              </>
            )}
          </button>

          {isAdminAuthenticated && onOpenAdminAffiliate && (
            <button
              type="button"
              onClick={onOpenAdminAffiliate}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Manage Affiliate Products</span>
            </button>
          )}
        </div>
      </div>

      {/* Storefront Header & FTC Amazon Associate Disclosure */}
      <header className="space-y-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 max-w-2xl">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Alif News 24 Gear &amp; Recommendations
          </p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Curated Amazon Products
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Click any product to read full details or share it with others, or head directly to Amazon to check live offers.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-slate-800 dark:text-slate-200">Affiliate Disclosure:</strong> As an Amazon Associate, Alif News 24 earns from qualifying purchases. Clicking &ldquo;View on Amazon&rdquo; opens the official Amazon product page at no extra cost to you.
          </p>
        </div>
      </header>

      {/* Search & Category Tabs (Only shown when products exist) */}
      {publishedProducts.length > 0 && (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  selectedCategory === cat
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72 shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search recommended products..."
              className="min-h-[42px] w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
            />
          </div>
        </div>
      )}

      {/* Product Grid or Clean Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
          <ShoppingBag className="w-10 h-10 text-amber-600/70 mx-auto" />
          <h2 className="font-serif font-bold text-xl text-slate-900 dark:text-white">
            {publishedProducts.length === 0
              ? 'Curated Amazon Recommendations Coming Soon'
              : 'No products match your search'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            {publishedProducts.length === 0
              ? 'Our editorial team is curating verified product picks. Check back shortly or explore our latest dispatches on the frontpage.'
              : 'Try clearing your search keyword or switching category filters.'}
          </p>
          {publishedProducts.length === 0 && isAdminAuthenticated && onOpenAdminAffiliate && (
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenAdminAffiliate}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Your First Amazon Product</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredProducts.map((product) => {
            const detailPath = getAffiliateProductPath(product);
            const targetHref = buildAmazonAffiliateUrl(product.amazonUrl, amazonAffiliateTag);
            const cardShareKey = `card-${product.id}`;

            return (
              <article
                key={product.id}
                className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between hover:border-amber-400/80 dark:hover:border-amber-600/80 transition-colors"
              >
                <div>
                  {/* Clickable Image Stage -> Opens Dedicated Product Detail Page */}
                  <a
                    href={detailPath}
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectProduct(product);
                    }}
                    className="block aspect-4/3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 overflow-hidden cursor-pointer"
                  >
                    <ProductCardImage src={product.imageUrl} alt={product.title} />
                  </a>

                  {/* Product Details (Zero-Pill Typography, Clickable Title) */}
                  <div className="p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider">
                      <span className="text-amber-700 dark:text-amber-400 truncate">
                        {product.category}
                        {product.brand ? ` · ${product.brand}` : ''}
                      </span>
                      {(product.badgeText || product.isFeatured) && (
                        <span className="text-slate-500 dark:text-slate-400 shrink-0">
                          {product.badgeText || 'Featured Pick'}
                        </span>
                      )}
                    </div>

                    <h2 className="font-bold text-base leading-snug text-slate-950 dark:text-white line-clamp-2">
                      <a
                        href={detailPath}
                        onClick={(e) => {
                          e.preventDefault();
                          onSelectProduct(product);
                        }}
                        className="hover:text-amber-700 dark:hover:text-amber-400 transition-colors"
                      >
                        {product.title}
                      </a>
                    </h2>

                    <RatingStarsRow
                      rating={product.rating}
                      reviewCount={product.reviewCount}
                      size="sm"
                    />

                    {product.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                        {stripMarkdownPreview(product.description)}
                      </p>
                    )}
                  </div>
                </div>

                {/* Pricing + Details + Amazon CTA + Share Button */}
                <div className="px-5 pb-5 pt-2 space-y-3">
                  {(product.price || product.originalPrice) && (
                    <div className="flex items-baseline gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {product.price && (
                        <span className="text-lg font-extrabold text-slate-950 dark:text-white tabular-nums">
                          {product.price}
                        </span>
                      )}
                      {product.originalPrice && (
                        <span className="text-xs text-slate-400 line-through tabular-nums">
                          {product.originalPrice}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <a
                      href={detailPath}
                      onClick={(e) => {
                        e.preventDefault();
                        onSelectProduct(product);
                      }}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white font-bold text-xs transition-colors"
                    >
                      <span>View Details</span>
                    </a>

                    <a
                      href={targetHref}
                      target="_blank"
                      rel="nofollow sponsored noopener noreferrer"
                      onClick={() => handleProductClick(product.id)}
                      className="min-h-[44px] flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs tracking-wide transition-colors"
                    >
                      <span>Amazon</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        handleShareTarget({
                          key: cardShareKey,
                          title: product.title,
                          text:
                            product.description ||
                            `Check out ${product.title} on Alif News 24`,
                          path: detailPath,
                        })
                      }
                      aria-label={`Share ${product.title}`}
                      title="Share product link"
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                    >
                      {copiedKey === cardShareKey ? (
                        <Check className="w-4 h-4 text-emerald-600" />
                      ) : (
                        <Share2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
