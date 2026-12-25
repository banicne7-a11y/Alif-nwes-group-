import React, { useState } from 'react';
import {
  ArrowLeft,
  Flame,
  Search,
  Eye,
  MessageSquare,
  Share2,
  Calendar,
  Clock,
  Send,
  Sun,
  Moon,
  Tv,
  CheckCircle,
  FileCode,
  Mail,
  Menu,
  X,
  ChevronRight,
  TrendingUp,
  Bookmark,
  Globe,
  Radio,
  ExternalLink,
  Lock,
  ShoppingBag,
} from 'lucide-react';
import { db } from '../../services/db';
import { trackArticleCountryView } from '../../services/countryViews';
import { api } from '../../services/api';
import { Post, Comment, Page, AdPlacement, TargetCountry, AffiliateProduct } from '../../types';
import { AffiliateStoreView } from './AffiliateStoreView';
import { AuthorProfileView } from './AuthorProfileView';
import { navigateTo, replaceRoute, parseCurrentRoute } from '../../services/router';
import { ALIF_SHEEN_AUTHOR, BUILTIN_POLICY_PAGES_BY_SLUG } from '../../data/editorialContent';
import {
  COUNTRY_EDITIONS,
  doesPostBelongToEdition,
  getPostPublicPath,
  isCountryEditionSlug,
} from '../../utils/countryEditions';
import {
  findAffiliateProductByParam,
  getAffiliateProductPath,
  getAffiliateProductSlug,
} from '../../utils/affiliateUrl';
import { updatePageSeo, applyPostSeoToHead, applyHomeSeoToHead } from '../../services/seo';
import {
  AdSlotRenderer,
  ensureAdSenseScript,
  isRealPublisherId,
} from './AdSlotRenderer';
import {
  formatArticleForReader,
  estimateReadingTimeMinutes,
  FormattedSection,
} from '../../utils/articleFormatter';
import { renderInlineFormatting } from '../../utils/inlineFormat';

interface PublicWebsiteViewProps {
  onBackToAdmin: () => void;
  onOpenAdminLogin: () => void;
  isAdminAuthenticated: boolean;
  onLogoutAdmin: () => void;
  onOpenAdminAffiliate?: () => void;
  initialPost?: Post | null;
  initialPage?: Page | null;
}

export const PublicWebsiteView: React.FC<PublicWebsiteViewProps> = ({
  onBackToAdmin,
  onOpenAdminLogin,
  isAdminAuthenticated,
  onLogoutAdmin,
  onOpenAdminAffiliate,
  initialPost,
  initialPage,
}) => {
  const [posts, setPosts] = useState<Post[]>(() => db.getPosts().filter((p) => p.status === 'published'));
  const [categories, setCategories] = useState(() => db.getCategories());
  const [pages, setPages] = useState<Page[]>(() => db.getPages());
  const [ads, setAds] = useState<AdPlacement[]>(() => db.getAds());
  const [affiliateProducts, setAffiliateProducts] = useState<AffiliateProduct[]>(() =>
    db.getAffiliateProducts()
  );
  const [isAffiliateRoute, setIsAffiliateRoute] = useState<boolean>(() => {
    const r = parseCurrentRoute();
    return r.type === 'affiliate';
  });
  const [selectedAffiliateSlug, setSelectedAffiliateSlug] = useState<string | null>(() => {
    const r = parseCurrentRoute();
    return r.type === 'affiliate' ? r.productSlug || null : null;
  });
  const [activeAuthorSlug, setActiveAuthorSlug] = useState<string | null>(() => {
    const r = parseCurrentRoute();
    return r.type === 'author' ? r.slug : null;
  });
  const [settings, setSettings] = useState(() => db.getSettings());
  const [footerConfig, setFooterConfig] = useState(() => db.getFooterConfig());
  const [commentsList, setCommentsList] = useState<Comment[]>(() => db.getComments().filter((c) => c.status === 'approved'));
  const [stickyAdDismissed, setStickyAdDismissed] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    const r = parseCurrentRoute();
    if (r.type === 'category') {
      const matched = db.getCategories().find(
        (c) => c.slug.toLowerCase() === r.slug.toLowerCase() || c.name.toLowerCase() === r.slug.toLowerCase()
      );
      return matched ? matched.name : r.slug;
    }
    return 'all';
  });
  const [activeCountry, setActiveCountry] = useState<TargetCountry>(() => {
    const r = parseCurrentRoute();
    if (r.type === 'country') return r.country;
    if (r.type === 'article' && r.country) return r.country;
    return 'global';
  });
  const [activeArticle, setActiveArticle] = useState<Post | null>(initialPost || null);
  const [activePage, setActivePage] = useState<Page | null>(initialPage || null);
  const [routeResolving, setRouteResolving] = useState<boolean>(() => {
    const r = parseCurrentRoute();
    return (r.type === 'article' && !initialPost) || (r.type === 'page' && !initialPage);
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [pageSearchQuery, setPageSearchQuery] = useState('');
  const [darkMode, setDarkMode] = useState(false);
  const [drawerMenuOpen, setDrawerMenuOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState<Date>(() => new Date());
  const [readerTextSize, setReaderTextSize] = useState<'normal' | 'large'>('normal');
  const [scrollProgress, setScrollProgress] = useState(0);
  const [visiblePostsLimit, setVisiblePostsLimit] = useState(10);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState<boolean>(() => db.getPostsPaginationState().hasMore);
  const [extraRelatedPosts, setExtraRelatedPosts] = useState<Post[]>([]);

  // New comment form state on article page
  const [commentName, setCommentName] = useState('');
  const [commentEmail, setCommentEmail] = useState('');
  const [commentText, setCommentText] = useState('');
  const [commentSubmitted, setCommentSubmitted] = useState<'approved' | 'pending' | null>(null);

  // Contact page form simulator
  const [contactSent, setContactSent] = useState(false);

  // Newsletter subscription simulator
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterSubscribed, setNewsletterSubscribed] = useState(false);

  // Share message simulator
  const [shareCopied, setShareCopied] = useState(false);

  const handleOpenArticle = (post: Post) => {
    setIsAffiliateRoute(false);
    setActiveAuthorSlug(null);
    setActiveArticle(post);
    setActivePage(null);
    if (post.targetCountry && isCountryEditionSlug(post.targetCountry)) {
      setActiveCountry(post.targetCountry);
    }
    navigateTo(getPostPublicPath(post));
    applyPostSeoToHead(post);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAuthor = (authorSlug: string = ALIF_SHEEN_AUTHOR.slug) => {
    const clean = (authorSlug || ALIF_SHEEN_AUTHOR.slug).toLowerCase().trim();
    setIsAffiliateRoute(false);
    setActiveArticle(null);
    setActivePage(null);
    setActiveAuthorSlug(clean);
    navigateTo(`/author/${encodeURIComponent(clean)}`);
    updatePageSeo({
      title: `${ALIF_SHEEN_AUTHOR.name} — ${ALIF_SHEEN_AUTHOR.role}`,
      description: ALIF_SHEEN_AUTHOR.bio,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAffiliateStore = () => {
    setIsAffiliateRoute(true);
    setActiveAuthorSlug(null);
    setSelectedAffiliateSlug(null);
    setActiveArticle(null);
    setActivePage(null);
    navigateTo('/affiliated-produts');
    updatePageSeo({
      title: 'Recommended Amazon Products & Gear',
      description:
        'Curated Amazon product picks, electronics, workspace gear, and essentials recommended by Alif News 24.',
      canonicalUrl:
        (typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online') +
        '/affiliated-produts',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenAffiliateProduct = (product: AffiliateProduct) => {
    const prodPath = getAffiliateProductPath(product);
    const prodSlug = getAffiliateProductSlug(product);
    setIsAffiliateRoute(true);
    setSelectedAffiliateSlug(prodSlug);
    setActiveArticle(null);
    setActivePage(null);
    navigateTo(prodPath);
    updatePageSeo({
      title: `${product.title}${product.price ? ` (${product.price})` : ''}`,
      description:
        product.description ||
        `Recommended ${product.category} pick on Alif News 24. View full product details and verified Amazon listing.`,
      ogImage: product.imageUrl || undefined,
      canonicalUrl:
        (typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online') +
        prodPath,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Real live clock for top newspaper masthead bar
  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Reading progress indicator while reading an article
  React.useEffect(() => {
    if (!activeArticle) {
      setScrollProgress(0);
      return;
    }
    const onScroll = () => {
      const docEl = document.documentElement;
      const total = docEl.scrollHeight - window.innerHeight;
      if (total <= 0) {
        setScrollProgress(0);
        return;
      }
      setScrollProgress(Math.min(100, Math.max(0, (window.scrollY / total) * 100)));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [activeArticle]);

  // Strict 1-person = 1-view counter for both card clicks and direct shared URLs
  React.useEffect(() => {
    if (activeArticle && activeArticle.status === 'published') {
      db.incrementPostViews(activeArticle.id);
      void trackArticleCountryView(activeArticle.id, activeArticle.title);
      const updated = db.getPosts().find((p) => p.id === activeArticle.id);
      if (updated && updated.views !== activeArticle.views) {
        setActiveArticle(updated);
      }
    }
  }, [activeArticle?.id, activeArticle?.status]);

  // Hydrate full article body on demand from Edge CDN-cached /api/article (keeps public-feed tiny)
  React.useEffect(() => {
    let cancelled = false;
    const needsBody =
      activeArticle &&
      activeArticle.slug &&
      !activeArticle.content &&
      (!Array.isArray(activeArticle.blocks) || activeArticle.blocks.length === 0);

    const route = parseCurrentRoute();
    const targetSlug = needsBody
      ? activeArticle.slug
      : !activeArticle && route.type === 'article' && route.slug
      ? route.slug
      : '';

    if (!targetSlug) return;

    fetch(`/api/article?slug=${encodeURIComponent(targetSlug)}`, {
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (res.status === 429 || res.status === 503) {
          try {
            window.localStorage.setItem('alif_fb_quota_backoff_until', String(Date.now() + 10 * 60 * 1000));
          } catch {
            // Ignore storage errors
          }
          window.dispatchEvent(new CustomEvent('app:firebase-quota-exceeded'));
          return null;
        }
        if (!res.ok) return null;
        const json: any = await res.json();
        if (json?.stale) {
          try {
            window.localStorage.setItem('alif_fb_quota_backoff_until', String(Date.now() + 10 * 60 * 1000));
          } catch {
            // Ignore storage errors
          }
          window.dispatchEvent(new CustomEvent('app:firebase-quota-exceeded'));
        }
        return json?.ok && json?.article ? (json.article as Post) : null;
      })
      .then((fullArticle) => {
        if (cancelled || !fullArticle) return;
        db.mergeHydratedPost(fullArticle);
        setActiveArticle((prev) => {
          if (!prev || prev.slug === fullArticle.slug || prev.id === fullArticle.id) {
            return { ...(prev || {}), ...fullArticle };
          }
          return prev;
        });
        setRouteResolving(false);
      })
      .catch(() => {
        // Keep existing cached/SSR summary state if offline
      });

    return () => {
      cancelled = true;
    };
  }, [activeArticle?.slug, activeArticle?.id, activeArticle?.content, activeArticle?.blocks?.length]);

  // Sync direct-URL route props whenever App.tsx resolves article/page after Firestore loads
  React.useEffect(() => {
    if (initialPost) {
      setActiveArticle(initialPost);
      setActivePage(null);
      setRouteResolving(false);
    } else {
      const r = parseCurrentRoute();
      if (r.type !== 'article') {
        setActiveArticle(null);
      }
    }
  }, [initialPost]);

  React.useEffect(() => {
    if (initialPage) {
      setActivePage(initialPage);
      setActiveArticle(null);
      setRouteResolving(false);
    } else {
      const r = parseCurrentRoute();
      if (r.type !== 'page') {
        setActivePage(null);
      }
    }
  }, [initialPage]);

  // Safety timeout so an unknown /news/non-existent URL falls back cleanly after Firestore checks
  React.useEffect(() => {
    if (!routeResolving) return;
    const timer = window.setTimeout(() => setRouteResolving(false), 3000);
    return () => window.clearTimeout(timer);
  }, [routeResolving]);

  // Client-side geo auto-edition check ONLY when entering root '/' cleanly (bots are skipped)
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const r = parseCurrentRoute();
    if (r.type !== 'home') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('edition') === 'global' || params.get('noredirect') === '1') {
      document.cookie = 'alif_edition_override=global; path=/; max-age=86400';
      return;
    }
    if (document.cookie.includes('alif_edition_override=global')) return;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    if (
      /(googlebot|google-inspectiontool|googleother|storebot-google|apis-google|adsbot-google|mediapartners-google|bingbot|yandexbot|duckduckbot|baiduspider|applebot|lighthouse|chrome-lighthouse|pagespeed|headlesschrome|crawler|spider|bot\b)/i.test(
        ua
      )
    ) {
      return;
    }

    let cancelled = false;
    api.fetchGeoCountry().then((geo) => {
      if (cancelled || geo.isBot) return;
      if (geo.edition && isCountryEditionSlug(geo.edition)) {
        setActiveCountry(geo.edition);
        replaceRoute('/' + geo.edition);
        applyHomeSeoToHead(COUNTRY_EDITIONS[geo.edition].tagline);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Real-time Firestore DB listener so edits from Admin reflect live on all phones
  React.useEffect(() => {
    const refreshFromDb = () => {
      const latestPosts = db.getPosts().filter((p) => p.status === 'published');
      const latestCats = [...db.getCategories()];
      const latestPages = [...db.getPages()];
      setPosts(latestPosts);
      setCategories(latestCats);
      setPages(latestPages);
      setAds([...db.getAds()]);
      setAffiliateProducts([...db.getAffiliateProducts()]);
      setSettings({ ...db.getSettings() });
      setFooterConfig({ ...db.getFooterConfig() });
      setCommentsList(db.getComments().filter((c) => c.status === 'approved'));
      setHasMorePosts(db.getPostsPaginationState().hasMore);

      const route = parseCurrentRoute();
      if (route.type === 'affiliate') {
        setIsAffiliateRoute(true);
        setActiveAuthorSlug(null);
        setSelectedAffiliateSlug(route.productSlug || null);
        setActiveArticle(null);
        setActivePage(null);
        setRouteResolving(false);
      } else if (route.type === 'author') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(route.slug);
        setActiveArticle(null);
        setActivePage(null);
        setRouteResolving(false);
      } else if (route.type === 'article') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        const foundPost = latestPosts.find((p) => p.slug === route.slug || p.id === route.slug);
        if (foundPost) {
          setActiveArticle(foundPost);
          setActivePage(null);
          if (route.country) setActiveCountry(route.country);
          else if (foundPost.targetCountry && isCountryEditionSlug(foundPost.targetCountry)) {
            setActiveCountry(foundPost.targetCountry);
          }
          setRouteResolving(false);
        }
      } else if (route.type === 'country') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        setActiveCountry(route.country);
        setActiveArticle(null);
        setActivePage(null);
        setRouteResolving(false);
      } else if (route.type === 'page') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        const foundPage =
          latestPages.find((p) => p.slug === route.slug || p.id === route.slug) ||
          BUILTIN_POLICY_PAGES_BY_SLUG[route.slug.toLowerCase().trim()];
        if (foundPage) {
          setActivePage(foundPage);
          setActiveArticle(null);
          setRouteResolving(false);
        }
      } else if (route.type === 'category') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        const matchedCat = latestCats.find(
          (c) => c.slug.toLowerCase() === route.slug.toLowerCase() || c.name.toLowerCase() === route.slug.toLowerCase()
        );
        if (matchedCat) {
          setSelectedCategory(matchedCat.name);
        }
        setRouteResolving(false);
      } else {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        setRouteResolving(false);
      }

      setActiveArticle((prev) => {
        if (!prev) return prev;
        return latestPosts.find((p) => p.id === prev.id || p.slug === prev.slug) || prev;
      });
    };

    const unsub = db.subscribe(refreshFromDb);
    return unsub;
  }, []);

  // Load Google AdSense script when real Publisher ID + Auto Ads or active AdSense slots exist
  React.useEffect(() => {
    const hasActiveAdSenseSlot = ads.some(
      (a) => a.status === 'Active' && a.type === 'AdSense' && a.customCode?.trim()
    );
    if (isRealPublisherId(settings.adsenseClientId) && (settings.autoAds || hasActiveAdSenseSlot)) {
      ensureAdSenseScript(settings.adsenseClientId);
    }
  }, [settings.adsenseClientId, settings.autoAds, ads]);

  const footerPages = pages.filter((p) => p.showInFooter && p.status === 'published');

  const getPostCategoryList = (post: Post): string[] => {
    const raw =
      Array.isArray(post.categories) && post.categories.length > 0
        ? post.categories
        : post.category
        ? [post.category]
        : ['General'];
    return Array.from(new Set(raw.filter(Boolean)));
  };

  const postHasCategory = (post: Post, targetCat: string): boolean => {
    const norm = targetCat.toLowerCase().trim();
    const normSlug = norm.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    return getPostCategoryList(post).some((c) => {
      const cNorm = c.toLowerCase().trim();
      const cSlug = cNorm.replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
      return cNorm === norm || cSlug === norm || (normSlug && cSlug === normSlug);
    });
  };

  const activeCategories = categories.filter((c) =>
    posts.some((p) => postHasCategory(p, c.name) || postHasCategory(p, c.slug))
  );

  const editionPosts = posts.filter((p) => doesPostBelongToEdition(p, activeCountry));

  const filteredPosts = editionPosts.filter((p) => {
    if (selectedCategory !== 'all' && !postHasCategory(p, selectedCategory)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        p.excerpt.toLowerCase().includes(q) ||
        getPostCategoryList(p).some((c) => c.toLowerCase().includes(q)) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const featuredPost = editionPosts.find((p) => p.isBreaking) || editionPosts[0];
  const secondaryLeads = editionPosts.filter((p) => p.id !== featuredPost?.id).slice(0, 2);
  const mostReadPosts = [...editionPosts].sort((a, b) => b.views - a.views).slice(0, 5);
  const businessPosts = editionPosts
    .filter((p) =>
      getPostCategoryList(p).some((c) => c.toLowerCase().includes('business') || c.toLowerCase().includes('finance'))
    )
    .slice(0, 4);
  const techPosts = editionPosts
    .filter((p) =>
      getPostCategoryList(p).some((c) => c.toLowerCase().includes('tech') || c.toLowerCase().includes('science'))
    )
    .slice(0, 4);
  const opinionPost = editionPosts.find((p) => p.isEditorPick) || editionPosts[1] || editionPosts[0];

  const displayedGridPosts = filteredPosts.slice(0, visiblePostsLimit);
  const canLoadMore =
    !searchQuery.trim() &&
    (filteredPosts.length > visiblePostsLimit || (selectedCategory === 'all' && hasMorePosts));

  React.useEffect(() => {
    setVisiblePostsLimit(10);
    if (selectedCategory === 'all') return;
    let cancelled = false;
    db.fetchSectionPosts('category', { category: selectedCategory, limit: 10 }).then(() => {
      if (!cancelled) {
        setPosts(db.getPosts().filter((p) => p.status === 'published'));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, activeCountry]);

  React.useEffect(() => {
    if (!activeArticle) {
      setExtraRelatedPosts([]);
      return;
    }
    const activeCats = getPostCategoryList(activeArticle);
    const localMatches = posts.filter(
      (p) =>
        p.id !== activeArticle.id &&
        doesPostBelongToEdition(p, activeCountry) &&
        getPostCategoryList(p).some((c) => activeCats.some((ac) => ac.toLowerCase() === c.toLowerCase()))
    );
    if (localMatches.length >= 3 || activeCats.length === 0) {
      setExtraRelatedPosts([]);
      return;
    }
    let cancelled = false;
    db.fetchSectionPosts('related', {
      category: activeCats[0],
      limit: 6,
      excludeId: activeArticle.id,
    }).then((fetched) => {
      if (!cancelled && fetched.length > 0) {
        setExtraRelatedPosts(fetched.slice(0, 6));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeArticle?.id, activeCountry]);

  const handleLoadMorePosts = async () => {
    if (loadingMorePosts) return;
    const nextLimit = visiblePostsLimit + 10;
    if (filteredPosts.length > visiblePostsLimit) {
      setVisiblePostsLimit(nextLimit);
      return;
    }
    setLoadingMorePosts(true);
    try {
      const res = await db.loadMorePublicPosts(selectedCategory);
      setHasMorePosts(selectedCategory === 'all' ? res.hasMore : hasMorePosts);
      setVisiblePostsLimit(nextLimit);
    } finally {
      setLoadingMorePosts(false);
    }
  };

  const handlePostComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeArticle || !commentName.trim() || !commentText.trim()) return;

    const created = db.addComment(
      activeArticle.id,
      activeArticle.title,
      commentName.trim(),
      commentEmail.trim() || 'reader@example.com',
      commentText.trim()
    );

    setCommentsList(db.getComments().filter((c) => c.status === 'approved'));
    setCommentSubmitted(created.status === 'approved' ? 'approved' : 'pending');
    setCommentName('');
    setCommentEmail('');
    setCommentText('');
    setTimeout(() => setCommentSubmitted(null), 4000);
  };

  const handleNewsletterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    db.addSubscriber(newsletterEmail, 'US Edition Reader');
    setNewsletterSubscribed(true);
    setNewsletterEmail('');
    setTimeout(() => setNewsletterSubscribed(false), 5000);
  };

  const handleShare = async () => {
    if (activeArticle && typeof navigator !== 'undefined' && (navigator as any).share) {
      try {
        await (navigator as any).share({
          title: activeArticle.title,
          text: activeArticle.subtitle || activeArticle.excerpt,
          url: window.location.href,
        });
        return;
      } catch {
        // Fallback to clipboard copy if user dismisses native sheet
      }
    }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 3000);
    }
  };

  const handleSelectCountryEdition = (country: TargetCountry) => {
    setIsAffiliateRoute(false);
    setActiveAuthorSlug(null);
    setSelectedCategory('all');
    setActiveArticle(null);
    setActivePage(null);
    setActiveCountry(country);
    if (country === 'global') {
      if (typeof document !== 'undefined') {
        document.cookie = 'alif_edition_override=global; path=/; max-age=86400';
      }
      navigateTo('/?edition=global');
      applyHomeSeoToHead(COUNTRY_EDITIONS.global.tagline);
    } else {
      navigateTo('/' + country);
      applyHomeSeoToHead(COUNTRY_EDITIONS[country].tagline);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectHome = () => {
    setIsAffiliateRoute(false);
    setActiveAuthorSlug(null);
    setSelectedCategory('all');
    setActiveArticle(null);
    setActivePage(null);
    if (isCountryEditionSlug(activeCountry)) {
      navigateTo('/' + activeCountry);
      applyHomeSeoToHead(COUNTRY_EDITIONS[activeCountry].tagline);
    } else {
      navigateTo('/');
      applyHomeSeoToHead();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectCategory = (catName: string) => {
    setIsAffiliateRoute(false);
    setActiveAuthorSlug(null);
    setActiveArticle(null);
    setActivePage(null);
    if (catName.toLowerCase() === 'all') {
      handleSelectHome();
      return;
    } else {
      setSelectedCategory(catName);
      const catObj = categories.find((c) => c.name.toLowerCase() === catName.toLowerCase());
      const slug = catObj ? catObj.slug : catName.toLowerCase();
      navigateTo('/category/' + slug);
      updatePageSeo({ title: `${catName} News` });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectPage = (page: Page) => {
    setIsAffiliateRoute(false);
    setActiveAuthorSlug(null);
    setActivePage(page);
    setActiveArticle(null);
    navigateTo('/page/' + page.slug);
    updatePageSeo({
      title: page.seoTitle || page.title,
      description: page.seoDescription || page.title,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFooterLinkClick = (url: string) => {
    const cleanUrl = (url || '/').trim();
    const lowerUrl = cleanUrl.replace(/\/+$/, '').toLowerCase();
    if (lowerUrl === '/affiliated-produts' || lowerUrl === '/affiliated-products') {
      handleOpenAffiliateStore();
      return;
    }
    if (cleanUrl === '#login' || cleanUrl === '/admin') {
      onOpenAdminLogin();
      return;
    }
    if (cleanUrl === '/' || cleanUrl === '') {
      handleSelectHome();
      return;
    }
    if (cleanUrl.startsWith('/category/')) {
      const slug = cleanUrl.replace(/^\/category\//, '').split('/')[0];
      const matched = categories.find(
        (c) => c.slug.toLowerCase() === slug.toLowerCase() || c.name.toLowerCase() === slug.toLowerCase()
      );
      handleSelectCategory(matched ? matched.name : slug);
      return;
    }
    if (cleanUrl.startsWith('/author/') || cleanUrl === '/author') {
      const slug = cleanUrl.replace(/^\/author\/?/, '').split('/')[0] || ALIF_SHEEN_AUTHOR.slug;
      handleOpenAuthor(slug);
      return;
    }
    if (cleanUrl.startsWith('/page/')) {
      const slug = cleanUrl.replace(/^\/page\//, '').split('/')[0];
      const matched =
        pages.find((p) => p.slug === slug || p.id === slug) ||
        BUILTIN_POLICY_PAGES_BY_SLUG[slug.toLowerCase().trim()];
      if (matched) {
        handleSelectPage(matched);
        return;
      }
    }
    const bareSlug = cleanUrl.replace(/^\//, '').split('/')[0].toLowerCase();
    if (bareSlug === 'global') {
      handleSelectCountryEdition('global');
      return;
    }
    if (isCountryEditionSlug(bareSlug)) {
      handleSelectCountryEdition(bareSlug);
      return;
    }
    if (cleanUrl === '/rss' || cleanUrl === '/rss.xml') {
      window.open('/rss.xml', '_blank', 'noopener,noreferrer');
      return;
    }
    if (bareSlug) {
      const matchedBySlug = pages.find(
        (p) => p.slug.toLowerCase() === bareSlug || p.id === bareSlug
      );
      if (matchedBySlug) {
        handleSelectPage(matchedBySlug);
        return;
      }
    }
    if (cleanUrl.startsWith('/news/') || cleanUrl.startsWith('/article/')) {
      const slug = cleanUrl.replace(/^\/(news|article)\//, '').split('/')[0];
      const matched = posts.find((p) => p.slug === slug || p.id === slug);
      if (matched) {
        handleOpenArticle(matched);
        return;
      }
    }
    if (cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')) {
      window.open(cleanUrl, '_blank', 'noopener,noreferrer');
      return;
    }
    handleSelectHome();
  };

  // Synchronize route on popstate and initial load
  React.useEffect(() => {
    if (initialPost) {
      setActiveArticle(initialPost);
      setActivePage(null);
      setActiveAuthorSlug(null);
      applyPostSeoToHead(initialPost);
    } else if (initialPage) {
      setActivePage(initialPage);
      setActiveArticle(null);
      setActiveAuthorSlug(null);
      updatePageSeo({
        title: initialPage.seoTitle || initialPage.title,
        description: initialPage.seoDescription || initialPage.title,
      });
    } else {
      const route = parseCurrentRoute();
      if (route.type === 'article') {
        const found = db.getPosts().find((p) => p.slug === route.slug || p.id === route.slug);
        if (found) {
          setActiveArticle(found);
          setActivePage(null);
          setActiveAuthorSlug(null);
          applyPostSeoToHead(found);
        }
      } else if (route.type === 'author') {
        setActiveAuthorSlug(route.slug);
        setActiveArticle(null);
        setActivePage(null);
        updatePageSeo({
          title: `${ALIF_SHEEN_AUTHOR.name} — ${ALIF_SHEEN_AUTHOR.role}`,
          description: ALIF_SHEEN_AUTHOR.bio,
        });
      } else if (route.type === 'page') {
        const found =
          db.getPages().find((p) => p.slug === route.slug || p.id === route.slug) ||
          BUILTIN_POLICY_PAGES_BY_SLUG[route.slug.toLowerCase().trim()];
        if (found) {
          setActivePage(found);
          setActiveArticle(null);
          setActiveAuthorSlug(null);
          updatePageSeo({
            title: found.seoTitle || found.title,
            description: found.seoDescription || found.title,
          });
        }
      } else if (route.type === 'country') {
        setActiveCountry(route.country);
        setSelectedCategory('all');
        setActiveArticle(null);
        setActivePage(null);
        updatePageSeo({ title: COUNTRY_EDITIONS[route.country].tagline });
      } else if (route.type === 'category') {
        setSelectedCategory(route.slug);
        setActiveArticle(null);
        setActivePage(null);
        updatePageSeo({ title: `${route.slug.toUpperCase()} News` });
      } else if (route.type === 'affiliate') {
        setIsAffiliateRoute(true);
        setSelectedAffiliateSlug(route.productSlug || null);
        setActiveArticle(null);
        setActivePage(null);
        const matchedProd = route.productSlug
          ? findAffiliateProductByParam(db.getAffiliateProducts(), route.productSlug)
          : undefined;
        updatePageSeo({
          title: matchedProd
            ? `${matchedProd.title}${matchedProd.price ? ` (${matchedProd.price})` : ''}`
            : 'Recommended Amazon Products & Gear',
          description:
            matchedProd?.description ||
            'Curated Amazon product picks, electronics, workspace gear, and essentials recommended by Alif News 24.',
          ogImage: matchedProd?.imageUrl || undefined,
        });
      } else {
        setIsAffiliateRoute(false);
        setSelectedAffiliateSlug(null);
        applyHomeSeoToHead();
      }
    }

    const handlePopState = () => {
      const route = parseCurrentRoute();
      const latestPosts = db.getPosts().filter((p) => p.status === 'published');
      const latestPages = db.getPages();
      if (route.type === 'affiliate') {
        setIsAffiliateRoute(true);
        setSelectedAffiliateSlug(route.productSlug || null);
        setActiveArticle(null);
        setActivePage(null);
        const matchedProd = route.productSlug
          ? findAffiliateProductByParam(db.getAffiliateProducts(), route.productSlug)
          : undefined;
        updatePageSeo({
          title: matchedProd
            ? `${matchedProd.title}${matchedProd.price ? ` (${matchedProd.price})` : ''}`
            : 'Recommended Amazon Products & Gear',
          description:
            matchedProd?.description ||
            'Curated Amazon product picks, electronics, workspace gear, and essentials recommended by Alif News 24.',
          ogImage: matchedProd?.imageUrl || undefined,
        });
      } else if (route.type === 'article') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        const found = latestPosts.find((p) => p.slug === route.slug || p.id === route.slug);
        if (found) {
          setActiveArticle(found);
          setActivePage(null);
          if (route.country) setActiveCountry(route.country);
          applyPostSeoToHead(found);
        }
      } else if (route.type === 'author') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(route.slug);
        setActiveArticle(null);
        setActivePage(null);
      } else if (route.type === 'country') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        setActiveCountry(route.country);
        setSelectedCategory('all');
        setActiveArticle(null);
        setActivePage(null);
        updatePageSeo({ title: COUNTRY_EDITIONS[route.country].tagline });
      } else if (route.type === 'page') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        const found =
          latestPages.find((p) => p.slug === route.slug || p.id === route.slug) ||
          BUILTIN_POLICY_PAGES_BY_SLUG[route.slug.toLowerCase().trim()];
        if (found) {
          setActivePage(found);
          setActiveArticle(null);
          updatePageSeo({
            title: found.seoTitle || found.title,
            description: found.seoDescription || found.title,
          });
        }
      } else if (route.type === 'category') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        setSelectedCategory(route.slug);
        setActiveArticle(null);
        setActivePage(null);
        updatePageSeo({ title: `${route.slug.toUpperCase()} News` });
      } else if (route.type === 'home') {
        setIsAffiliateRoute(false);
        setActiveAuthorSlug(null);
        setActiveCountry('global');
        setActiveArticle(null);
        setActivePage(null);
        setSelectedCategory('all');
        applyHomeSeoToHead();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [initialPost, initialPage]);

  const liveDateLabel = currentTime.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const liveClockLabel = currentTime.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const activeSections: FormattedSection[] = activeArticle
    ? formatArticleForReader(activeArticle.blocks, activeArticle.content, activeArticle.title)
    : [];
  const activeReadMinutes = activeArticle
    ? estimateReadingTimeMinutes(activeSections, activeArticle.title)
    : 1;
  const activeArticleComments = activeArticle
    ? commentsList.filter((c) => c.postId === activeArticle.id)
    : [];
  const relatedArticles = activeArticle
    ? (() => {
        const activeCats = getPostCategoryList(activeArticle).map((c) => c.toLowerCase());
        const combined = [...posts, ...extraRelatedPosts];
        const deduped = new Map<string, Post>();
        for (const p of combined) {
          if (p.id !== activeArticle.id && doesPostBelongToEdition(p, activeCountry) && !deduped.has(p.id)) {
            deduped.set(p.id, p);
          }
        }
        return Array.from(deduped.values())
          .sort((a, b) => {
            const aShared = getPostCategoryList(a).filter((c) => activeCats.includes(c.toLowerCase())).length;
            const bShared = getPostCategoryList(b).filter((c) => activeCats.includes(c.toLowerCase())).length;
            return bShared - aShared;
          })
          .slice(0, 6);
      })()
    : [];

  return (
    <div
      className={`min-h-screen font-['Plus_Jakarta_Sans',sans-serif] ${
        darkMode ? 'dark bg-[#0B0F19] text-slate-100' : 'bg-[#FAFAFB] text-slate-900'
      }`}
    >
      {/* Reading progress hairline while reading an article */}
      {activeArticle && (
        <div className="fixed top-0 left-0 right-0 z-50 h-0.5 bg-transparent pointer-events-none">
          <div
            className="h-full bg-red-600 transition-all duration-150"
            style={{ width: `${scrollProgress}%` }}
          />
        </div>
      )}

      {/* 1. TOP GLOBAL NEWSPAPER BAR (REAL LIVE DATE & CLOCK) */}
      <div className="bg-[#0B132B] text-slate-300 border-b border-slate-800 text-xs px-4 sm:px-8 py-2">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 text-[11px]">
            <span className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>{liveDateLabel}</span>
            </span>
            <span className="text-slate-500">·</span>
            <span className="font-mono tabular-nums text-sky-300 font-semibold flex items-center gap-1">
              <Clock className="w-3 h-3 text-sky-400 shrink-0" />
              {liveClockLabel}
            </span>
            <span className="hidden md:inline text-slate-500">|</span>
            <span className="hidden md:inline text-slate-400">
              Edition:{' '}
              <strong className="text-white">
                {COUNTRY_EDITIONS[activeCountry].flag} {COUNTRY_EDITIONS[activeCountry].fullName}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {/* Admin-only quick country edition preview switcher */}
            {isAdminAuthenticated && (
              <div className="hidden lg:flex items-center gap-1 bg-slate-900 border border-slate-700 rounded-md px-1.5 py-0.5 text-[10px]">
                {(['usa', 'uk', 'canada', 'australia', 'global'] as TargetCountry[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleSelectCountryEdition(code)}
                    className={`px-1.5 py-0.5 rounded font-bold transition-colors cursor-pointer ${
                      activeCountry === code
                        ? 'bg-sky-500 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {COUNTRY_EDITIONS[code].flag} {COUNTRY_EDITIONS[code].label}
                  </button>
                ))}
              </div>
            )}

            {isAdminAuthenticated ? (
              <div className="flex items-center gap-2">
                <button
                  onClick={onBackToAdmin}
                  className="flex items-center gap-1.5 px-3 py-1 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-md font-bold text-xs transition-colors shadow-xs cursor-pointer"
                  title="Open Editorial Workspace"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Workspace</span>
                </button>
                <button
                  onClick={onLogoutAdmin}
                  className="px-2.5 py-1 text-slate-300 hover:text-white hover:bg-white/10 rounded-md text-xs font-semibold transition-colors cursor-pointer"
                  title="Sign Out"
                >
                  Exit
                </button>
              </div>
            ) : (
              <button
                onClick={onOpenAdminLogin}
                className="flex items-center gap-1.5 px-2.5 py-1 text-slate-300 hover:text-white hover:bg-white/10 rounded-md font-medium text-[11px] transition-colors cursor-pointer"
                title={COUNTRY_EDITIONS[activeCountry].tagline}
              >
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  {COUNTRY_EDITIONS[activeCountry].flag} {COUNTRY_EDITIONS[activeCountry].label} Edition
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. BREAKING NEWS TICKER */}
      {settings.breakingNewsTickerActive && (
        <div className="bg-red-600 text-white px-4 sm:px-8 py-1.5 flex items-center gap-3 text-xs overflow-hidden shadow-xs">
          <div className="max-w-7xl mx-auto w-full flex items-center gap-3">
            <span className="px-2.5 py-0.5 bg-black/40 font-extrabold uppercase rounded-sm text-[10px] tracking-wider shrink-0 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 fill-white animate-bounce" />
              BREAKING NEWS
            </span>
            <div className="truncate font-semibold tracking-wide text-xs">
              {settings.breakingNewsText}
            </div>
          </div>
        </div>
      )}

      {/* 3. 3-TOOTH DRAWER (ONLY PAGES - NO CATEGORIES) */}
      {drawerMenuOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            onClick={() => setDrawerMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity"
          />

          <div className="relative w-88 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col z-10 border-r border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* Drawer Header */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
              <div
                onClick={() => {
                  handleSelectHome();
                  setDrawerMenuOpen(false);
                }}
                className="flex items-center gap-2 cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="relative flex items-center justify-center w-8 h-8 bg-gradient-to-br from-red-600 via-rose-600 to-red-700 rounded-lg text-white font-serif font-black text-lg shadow-xs">
                    A
                    <span className="absolute -bottom-1 -right-1 px-1 bg-slate-950 text-[8px] font-sans font-black text-sky-400 rounded-xs border border-slate-700 leading-none">
                      24
                    </span>
                  </div>
                  <div>
                    <div className="flex items-center gap-1 font-serif font-black text-lg text-slate-900 dark:text-white leading-none">
                      <span>ALIF</span>
                      <span className="text-red-600 font-sans font-extrabold">NEWS</span>
                      <span className="text-xs px-1.5 py-0.2 bg-red-600 text-white font-sans rounded-sm font-black">24</span>
                      <span className="self-start -mt-0.5 px-1.5 py-0.5 bg-red-600 text-white rounded-sm text-[8px] font-sans font-black uppercase tracking-wider leading-none shadow-2xs">
                        {COUNTRY_EDITIONS[activeCountry].label}
                      </span>
                    </div>
                    <span className="block text-[9px] uppercase tracking-wider text-slate-400 font-bold mt-1">
                      Published Pages Directory
                    </span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setDrawerMenuOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
                title="Close Drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Drawer Body: ONLY PAGES */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 scrollbar-thin">
              <a
                href="/"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleSelectHome();
                    setDrawerMenuOpen(false);
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all border ${
                  !activeArticle && !activePage && !isAffiliateRoute
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-xs'
                    : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  Frontpage (All News)
                </span>
                <ChevronRight className="w-4 h-4 opacity-70" />
              </a>

              <a
                href="/affiliated-produts"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleOpenAffiliateStore();
                    setDrawerMenuOpen(false);
                  }
                }}
                className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                  isAffiliateRoute
                    ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                    : 'border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/40'
                }`}
              >
                <span className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4" />
                  <span>Amazon Products</span>
                </span>
                <ChevronRight className="w-4 h-4 opacity-70" />
              </a>

              {/* Page Search Input */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pageSearchQuery}
                  onChange={(e) => setPageSearchQuery(e.target.value)}
                  placeholder="Search pages..."
                  className={`w-full pl-9 pr-3 py-2 text-xs rounded-xl border focus:outline-hidden focus:ring-2 focus:ring-sky-500 ${
                    darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              {/* Published Pages List */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                    Published Pages
                  </p>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {pages.filter((p) => p.status === 'published').length} Pages
                  </span>
                </div>

                <div className="space-y-2">
                  {pages
                    .filter(
                      (p) =>
                        p.status === 'published' &&
                        (!pageSearchQuery.trim() ||
                          p.title.toLowerCase().includes(pageSearchQuery.toLowerCase()) ||
                          p.slug.toLowerCase().includes(pageSearchQuery.toLowerCase()))
                    )
                    .map((p) => (
                      <a
                        key={p.id}
                        href={`/page/${encodeURIComponent(p.slug)}`}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            handleSelectPage(p);
                            setDrawerMenuOpen(false);
                          }
                        }}
                        className={`w-full flex items-center justify-between p-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-left ${
                          activePage?.id === p.id
                            ? 'bg-sky-600 text-white border-sky-600 shadow-xs'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 hover:bg-slate-50 dark:hover:bg-slate-800/80 hover:border-sky-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`p-2 rounded-lg shrink-0 ${
                              activePage?.id === p.id
                                ? 'bg-white/20 text-white'
                                : 'bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            <FileCode className="w-4 h-4" />
                          </div>
                          <div className="truncate">
                            <p className="truncate font-bold text-xs">{p.title}</p>
                            <span
                              className={`text-[10px] uppercase font-mono ${
                                activePage?.id === p.id ? 'text-sky-100' : 'text-slate-400'
                              }`}
                            >
                              /{p.slug} • {p.template}
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 opacity-60 shrink-0 ml-2" />
                      </a>
                    ))}

                  {pages.filter(
                    (p) =>
                      p.status === 'published' &&
                      (!pageSearchQuery.trim() ||
                        p.title.toLowerCase().includes(pageSearchQuery.toLowerCase()) ||
                        p.slug.toLowerCase().includes(pageSearchQuery.toLowerCase()))
                  ).length === 0 && (
                    <div className="text-center py-6 text-xs text-slate-400">
                      No matching pages found
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Drawer Footer */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-2">
              {isAdminAuthenticated ? (
                <div className="space-y-1.5">
                  <button
                    onClick={() => {
                      setDrawerMenuOpen(false);
                      onBackToAdmin();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl font-bold text-xs transition-colors shadow-xs cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Open Editorial Workspace</span>
                  </button>
                  <button
                    onClick={() => {
                      setDrawerMenuOpen(false);
                      onLogoutAdmin();
                    }}
                    className="w-full py-2 text-center text-xs text-red-500 hover:text-red-600 font-semibold cursor-pointer"
                  >
                    Sign Out
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    setDrawerMenuOpen(false);
                    onOpenAdminLogin();
                  }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-semibold text-xs transition-colors cursor-pointer border border-slate-200 dark:border-slate-700"
                >
                  <Globe className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>Newsroom Edition · Desk</span>
                </button>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                <span>Theme Mode</span>
                <button
                  onClick={() => setDarkMode(!darkMode)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
                >
                  {darkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5" />}
                  <span>{darkMode ? 'Dark Mode' : 'Light Mode'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. MAIN EDITORIAL MASTHEAD */}
      <header className={`border-b ${darkMode ? 'bg-slate-900/90 border-slate-800' : 'bg-white border-slate-200'}`}>
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-5 flex items-center justify-between gap-4">
          {/* Left: 3-Tooth Hamburger Button (3-Tooth Pages Menu) */}
          <div className="flex items-center gap-4">
            <button
              onClick={() => setDrawerMenuOpen(true)}
              title="Open Pages Menu"
              aria-label="Open Pages Menu"
              className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white transition-all shadow-xs group cursor-pointer"
            >
              <div className="flex flex-col gap-1 items-center justify-center">
                <span className="w-5 h-0.5 bg-slate-800 dark:bg-slate-200 group-hover:bg-red-600 rounded-full transition-colors" />
                <span className="w-5 h-0.5 bg-slate-800 dark:bg-slate-200 group-hover:bg-red-600 rounded-full transition-colors" />
                <span className="w-5 h-0.5 bg-slate-800 dark:bg-slate-200 group-hover:bg-red-600 rounded-full transition-colors" />
              </div>
              <span className="text-xs font-extrabold text-slate-900 dark:text-slate-100 group-hover:text-red-600 transition-colors hidden sm:inline">
                Pages Menu
              </span>
            </button>

            <span className="hidden md:inline-block text-xs font-medium text-slate-400">
              Independent American Journalism
            </span>
          </div>

          {/* Center: Prestigious Alif News 24 Brand Logo */}
          <a
            href={isCountryEditionSlug(activeCountry) ? `/${activeCountry}` : '/'}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                handleSelectHome();
              }
            }}
            className="flex items-center gap-3 cursor-pointer select-none text-left"
          >
            {/* Custom Emblem */}
            <div className="relative flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 bg-gradient-to-br from-red-600 via-rose-600 to-red-700 rounded-xl shadow-md text-white font-serif font-black text-2xl sm:text-3xl tracking-tighter ring-2 ring-red-500/20 shrink-0">
              A
              <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 bg-slate-950 text-[9px] font-sans font-black text-emerald-400 rounded-sm border border-slate-700 leading-none shadow-xs">
                24
              </span>
            </div>

            <div className="flex flex-col">
              <div className="flex items-center gap-1.5 leading-none">
                <span className="font-serif font-black text-2xl sm:text-3.5xl tracking-tight text-slate-950 dark:text-white">
                  ALIF
                </span>
                <span className="font-sans font-black text-2xl sm:text-3.5xl text-red-600 tracking-tight">
                  NEWS
                </span>
                <span className="px-1.5 py-0.5 bg-red-600 text-white rounded-md text-sm sm:text-base font-black tracking-tight font-sans shadow-2xs">
                  24
                </span>
                <span
                  className="self-start -mt-0.5 px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[9px] sm:text-[10px] font-sans font-black uppercase tracking-wider leading-none whitespace-nowrap shadow-2xs"
                  title={COUNTRY_EDITIONS[activeCountry].tagline}
                >
                  {COUNTRY_EDITIONS[activeCountry].label}
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 font-bold tracking-wider mt-1 flex items-center gap-1.5">
                <span>Alif Sheen Group</span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="truncate">{COUNTRY_EDITIONS[activeCountry].tagline}</span>
              </p>
            </div>
          </a>

          {/* Right: Search & Dark Mode */}
          <div className="flex items-center gap-2.5">
            <div className="relative hidden md:block w-56 lg:w-68">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search politics, markets, tech..."
                className={`w-full pl-9 pr-3 py-1.5 text-xs rounded-xl border focus:outline-hidden focus:ring-2 focus:ring-sky-500 ${
                  darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-slate-100 border-slate-200 text-slate-900'
                }`}
              />
            </div>

            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              title="Toggle Theme"
            >
              {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* 5. CATEGORY NAVIGATION BAR + AMAZON PRODUCTS */}
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-7xl mx-auto px-4 sm:px-8 overflow-x-auto scrollbar-none">
            <nav className="flex items-center gap-2 py-2.5 text-xs font-bold whitespace-nowrap">
              <a
                href={isCountryEditionSlug(activeCountry) ? `/${activeCountry}` : '/'}
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleSelectHome();
                  }
                }}
                className={`min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-md transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  selectedCategory === 'all' && !activeArticle && !activePage && !isAffiliateRoute
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-extrabold shadow-2xs'
                    : 'text-slate-700 dark:text-slate-300 hover:text-red-600'
                }`}
              >
                All Stories
              </a>

              <a
                href="/affiliated-produts"
                onClick={(e) => {
                  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    handleOpenAffiliateStore();
                  }
                }}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md transition-colors cursor-pointer shrink-0 whitespace-nowrap font-extrabold ${
                  isAffiliateRoute
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                }`}
              >
                <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                <span>Amazon Products</span>
              </a>

              {activeCategories.map((c) => (
                <a
                  key={c.id}
                  href={`/category/${encodeURIComponent(c.slug)}`}
                  onClick={(e) => {
                    if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                      e.preventDefault();
                      handleSelectCategory(c.name);
                    }
                  }}
                  className={`min-h-[36px] inline-flex items-center px-3 py-1.5 rounded-md transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                    selectedCategory === c.name && !activeArticle && !activePage && !isAffiliateRoute
                      ? 'bg-red-600 text-white font-extrabold shadow-2xs'
                      : 'text-slate-700 dark:text-slate-300 hover:text-red-600'
                  }`}
                >
                  {c.name}
                </a>
              ))}
            </nav>
          </div>
        </div>
      </header>

      {/* 6. MAIN CONTENT AREA */}
      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-6">
        {/* Ad Space: Global Header Top Slot */}
        <AdSlotRenderer
          placementKey="global_header_top"
          ads={ads}
          publisherId={settings.adsenseClientId}
          className="mb-6"
        />

        {/* VIEW 0: DIRECT LINK LOADING SKELETON (While resolving /news/... or /page/... from Firestore) */}
        {routeResolving && !activePage && !activeArticle && !isAffiliateRoute && !activeAuthorSlug ? (
          <div className="max-w-4xl mx-auto py-12 space-y-6 animate-pulse">
            <div className="h-4 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-10 w-3/4 bg-slate-200 dark:bg-slate-800 rounded-lg" />
            <div className="h-64 w-full bg-slate-200 dark:bg-slate-800 rounded-2xl" />
            <div className="space-y-3">
              <div className="h-4 w-full bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-4 w-5/6 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="h-4 w-4/6 bg-slate-200 dark:bg-slate-800 rounded" />
            </div>
          </div>
        ) : activeAuthorSlug ? (
          <AuthorProfileView
            posts={posts}
            authorSlug={activeAuthorSlug}
            darkMode={darkMode}
            onSelectArticle={handleOpenArticle}
            onBackHome={handleSelectHome}
          />
        ) : isAffiliateRoute ? (
          <AffiliateStoreView
            products={affiliateProducts}
            amazonAffiliateTag={settings.amazonAffiliateTag}
            selectedProductSlug={selectedAffiliateSlug}
            onSelectProduct={handleOpenAffiliateProduct}
            onBackToStore={handleOpenAffiliateStore}
            onBackHome={handleSelectHome}
            isAdminAuthenticated={isAdminAuthenticated}
            onOpenAdminAffiliate={onOpenAdminAffiliate}
          />
        ) : activePage ? (
          <div className="space-y-6 max-w-4xl mx-auto">
            <button
              onClick={handleSelectHome}
              className="flex items-center gap-2 text-xs font-bold text-sky-600 hover:text-sky-700 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" /> Back to All Frontpage News
            </button>

            <div className={`p-8 md:p-12 rounded-2xl border shadow-xs space-y-6 ${darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="font-bold uppercase tracking-wider text-sky-600">
                  {activePage.template} Page
                </span>
                <span>·</span>
                <span>Last updated: {activePage.updatedAt}</span>
              </div>

              <h1 className="text-3xl md:text-4xl font-serif font-black tracking-tight text-slate-900 dark:text-white">
                {activePage.title}
              </h1>

              <div className="max-w-[68ch] font-['Source_Serif_4',Georgia,serif] text-slate-700 dark:text-slate-300 leading-[1.82] text-base md:text-[17px] space-y-5 pt-2">
                {formatArticleForReader([], activePage.content).map((sec) => {
                  if (sec.type === 'heading') {
                    const TagName = sec.level === 4 ? 'h4' : sec.level === 3 ? 'h3' : 'h2';
                    return (
                      <TagName
                        key={sec.id}
                        className="font-['Playfair_Display',Georgia,serif] font-bold text-xl text-slate-900 dark:text-white pt-4 border-t border-slate-100 dark:border-slate-800"
                      >
                        {sec.text}
                      </TagName>
                    );
                  }
                  if (sec.type === 'quote') {
                    return (
                      <blockquote
                        key={sec.id}
                        className="border-l-4 border-red-600 pl-4 italic text-slate-600 dark:text-slate-300 py-1"
                      >
                        {renderInlineFormatting(sec.text)}
                      </blockquote>
                    );
                  }
                  if (sec.type === 'callout') {
                    return (
                      <div
                        key={sec.id}
                        className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-sm"
                      >
                        {renderInlineFormatting(sec.text)}
                      </div>
                    );
                  }
                  if (sec.type === 'list') {
                    const ListEl = sec.ordered ? 'ol' : 'ul';
                    return (
                      <ListEl key={sec.id} className={sec.ordered ? 'list-decimal pl-6 space-y-1.5' : 'list-disc pl-6 space-y-1.5'}>
                        {sec.items.map((item, i) => (
                          <li key={i}>{renderInlineFormatting(item)}</li>
                        ))}
                      </ListEl>
                    );
                  }
                  if (sec.type === 'paragraph') {
                    return <p key={sec.id}>{renderInlineFormatting(sec.text)}</p>;
                  }
                  return null;
                })}
              </div>

              {activePage.template === 'contact' && (
                <div className="pt-6 border-t border-slate-200 dark:border-slate-800 mt-8 space-y-4">
                  <h3 className="font-extrabold text-lg text-slate-900 dark:text-white">
                    Contact Alif News 24 Editorial Desk (Alif Sheen Group)
                  </h3>

                  {contactSent ? (
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2">
                      <CheckCircle className="w-5 h-5 text-emerald-600" />
                      <span>Thank you! Your dispatch has been securely submitted to the news desk.</span>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        setContactSent(true);
                        setTimeout(() => setContactSent(false), 5000);
                      }}
                      className="space-y-3 text-xs"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          placeholder="Your Full Name *"
                          className="p-3 border rounded-xl focus:outline-hidden dark:bg-slate-800 dark:border-slate-700"
                        />
                        <input
                          type="email"
                          required
                          placeholder="Your Email Address *"
                          className="p-3 border rounded-xl focus:outline-hidden dark:bg-slate-800 dark:border-slate-700"
                        />
                      </div>
                      <textarea
                        rows={4}
                        required
                        placeholder="Provide details regarding your news tip, inquiry, or editorial correction..."
                        className="w-full p-3 border rounded-xl focus:outline-hidden dark:bg-slate-800 dark:border-slate-700"
                      />
                      <button
                        type="submit"
                        className="px-6 py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl cursor-pointer"
                      >
                        Submit Dispatch
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : activeArticle ? (
          /* VIEW 2: EDITORIAL ARTICLE READER VIEW */
          <div className="space-y-8 max-w-4xl mx-auto">
            {/* Top Reader Navigation & Accessibility Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                onClick={handleSelectHome}
                className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Frontpage</span>
              </button>

              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-400">Text size:</span>
                <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setReaderTextSize('normal')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      readerTextSize === 'normal'
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => setReaderTextSize('large')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                      readerTextSize === 'large'
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    A+
                  </button>
                </div>
              </div>
            </div>

            <AdSlotRenderer
              placementKey="article_header"
              ads={ads}
              publisherId={settings.adsenseClientId}
            />
            <AdSlotRenderer
              placementKey="article_mobile_top"
              ads={ads}
              publisherId={settings.adsenseClientId}
            />

            <article
              className={`px-5 py-7 sm:px-10 sm:py-10 md:px-14 md:py-12 rounded-2xl border shadow-xs ${
                darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200/90'
              }`}
            >
              {/* Article Editorial Header Column */}
              <header className="max-w-[68ch] mx-auto space-y-5">
                {/* Semantic Breadcrumb Navigation (Rank SEO Schema Sync) */}
                {settings.rankSeo?.enableBreadcrumbs !== false && (
                  <nav
                    aria-label="Breadcrumb"
                    className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500"
                  >
                    <a
                      href="/?edition=global"
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleSelectCountryEdition('global');
                        }
                      }}
                      className="hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                    >
                      Home
                    </a>
                    <ChevronRight className="w-3 h-3 opacity-60" />
                    <a
                      href={`/${
                        isCountryEditionSlug(activeArticle.targetCountry)
                          ? activeArticle.targetCountry
                          : 'usa'
                      }`}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleSelectCountryEdition(
                            isCountryEditionSlug(activeArticle.targetCountry)
                              ? activeArticle.targetCountry
                              : 'usa'
                          );
                        }
                      }}
                      className="hover:text-red-600 dark:hover:text-red-400 uppercase cursor-pointer"
                    >
                      {isCountryEditionSlug(activeArticle.targetCountry)
                        ? activeArticle.targetCountry
                        : 'News'}
                    </a>
                    <ChevronRight className="w-3 h-3 opacity-60" />
                    <span className="text-slate-600 dark:text-slate-300 font-semibold truncate max-w-[260px]">
                      {activeArticle.seo?.breadcrumbTitle || activeArticle.category || activeArticle.title}
                    </span>
                  </nav>
                )}
                {/* Clean unboxed metadata kicker */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {getPostCategoryList(activeArticle).map((catName, idx, arr) => (
                    <React.Fragment key={catName}>
                      <button
                        type="button"
                        onClick={() => handleSelectCategory(catName)}
                        className="text-red-600 dark:text-red-400 font-extrabold uppercase tracking-wider hover:underline cursor-pointer"
                      >
                        {catName}
                      </button>
                      {idx < arr.length - 1 && (
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
                      )}
                    </React.Fragment>
                  ))}
                  <span aria-hidden="true">·</span>
                  <span>{activeArticle.publishedAt || activeArticle.updatedAt}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeReadMinutes} min read</span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                    <Eye className="w-3.5 h-3.5 text-slate-400" />
                    {(activeArticle.views || 0).toLocaleString()}{' '}
                    {(activeArticle.views || 0) === 1 ? 'view' : 'views'}
                  </span>
                </div>

                {/* High-contrast Editorial Display Headline */}
                <h1 className="font-['Playfair_Display',Georgia,serif] text-[26px] sm:text-4xl md:text-[42px] font-extrabold leading-[1.16] tracking-tight text-slate-950 dark:text-white text-balance">
                  {activeArticle.title}
                </h1>

                {/* Lead Deck / Subtitle */}
                {activeArticle.subtitle && (
                  <p className="text-base sm:text-[19px] text-slate-600 dark:text-slate-300 leading-relaxed font-normal">
                    {activeArticle.subtitle}
                  </p>
                )}

                {/* Clean Author Byline & Share Strip */}
                <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-y border-slate-200 dark:border-slate-800">
                  <a
                    href={ALIF_SHEEN_AUTHOR.path}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        handleOpenAuthor(ALIF_SHEEN_AUTHOR.slug);
                      }
                    }}
                    className="flex items-center gap-3 group cursor-pointer"
                  >
                    {activeArticle.author?.avatar ? (
                      <img
                        src={activeArticle.author.avatar}
                        alt={activeArticle.author.name}
                        referrerPolicy="no-referrer"
                        className="w-10 h-10 rounded-full object-cover ring-1 ring-slate-200 dark:ring-slate-700 group-hover:ring-red-500 transition-all"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-sm group-hover:bg-red-700 transition-colors">
                        {(activeArticle.author?.name || 'A').charAt(0)}
                      </div>
                    )}
                    <div className="text-xs leading-snug">
                      <p className="font-bold text-slate-900 dark:text-white group-hover:text-red-600 transition-colors underline-offset-2 group-hover:underline">
                        By {activeArticle.author?.name || ALIF_SHEEN_AUTHOR.name}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {activeArticle.author?.role || 'Chief Editor'} · Alif News 24
                      </p>
                    </div>
                  </a>

                  <button
                    type="button"
                    onClick={handleShare}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{shareCopied ? 'Link Copied' : 'Share Story'}</span>
                  </button>
                </div>
              </header>

              {/* Featured Image with Figure Caption */}
              {activeArticle.featuredImage && (
                <figure className="max-w-3xl mx-auto my-7 sm:my-9">
                  <div className="rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-800">
                    <img
                      src={activeArticle.featuredImage}
                      alt={activeArticle.seo?.featuredImageAlt || activeArticle.title}
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[480px] object-cover"
                    />
                  </div>
                  <figcaption className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 italic leading-relaxed">
                    {(activeArticle as any).imageCaption || activeArticle.subtitle || activeArticle.title}
                  </figcaption>
                </figure>
              )}

              <AdSlotRenderer
                placementKey="article_after_cover"
                ads={ads}
                publisherId={settings.adsenseClientId}
                className="max-w-3xl mx-auto my-6"
              />

              {/* Optimal Reading Measure Prose Body */}
              <div
                className={`max-w-[68ch] mx-auto font-['Source_Serif_4',Georgia,serif] text-slate-800 dark:text-slate-200 ${
                  readerTextSize === 'large'
                    ? 'text-[18.5px] sm:text-[19.5px] leading-[1.85]'
                    : 'text-[16.5px] sm:text-[17.5px] leading-[1.82]'
                } space-y-5`}
              >
                {(() => {
                  let renderedFirstParagraph = false;
                  let paragraphCount = 0;
                  return activeSections.map((sec) => {
                    if (sec.type === 'paragraph') {
                      const isLead = !renderedFirstParagraph && sec.text.length > 60;
                      if (isLead) renderedFirstParagraph = true;
                      paragraphCount += 1;
                      return (
                        <React.Fragment key={sec.id}>
                          <p
                            className={
                              isLead
                                ? "first-letter:font-['Playfair_Display',Georgia,serif] first-letter:text-5xl first-letter:font-black first-letter:float-left first-letter:mr-3 first-letter:mt-1 first-letter:leading-[0.85] first-letter:text-slate-950 dark:first-letter:text-white"
                                : ''
                            }
                          >
                            {renderInlineFormatting(sec.text)}
                          </p>
                          {paragraphCount === 2 && (
                            <AdSlotRenderer
                              placementKey="article_in_content"
                              ads={ads}
                              publisherId={settings.adsenseClientId}
                              className="my-6"
                            />
                          )}
                        </React.Fragment>
                      );
                    }

                    if (sec.type === 'heading') {
                      const TagName = sec.level === 4 ? 'h4' : sec.level === 3 ? 'h3' : 'h2';
                      return (
                        <TagName
                          key={sec.id}
                          className="font-['Playfair_Display',Georgia,serif] font-bold text-xl sm:text-2xl text-slate-950 dark:text-white pt-5 mt-7 mb-1 border-t border-slate-100 dark:border-slate-800/80 leading-snug text-balance"
                        >
                          {sec.text}
                        </TagName>
                      );
                    }

                    if (sec.type === 'list') {
                      const ListEl = sec.ordered ? 'ol' : 'ul';
                      return (
                        <ListEl
                          key={sec.id}
                          className={`my-4 pl-6 space-y-2 ${
                            sec.ordered ? 'list-decimal' : 'list-disc'
                          } marker:text-red-600`}
                        >
                          {sec.items.map((item, idx) => (
                            <li key={idx} className="pl-1">
                              {renderInlineFormatting(item)}
                            </li>
                          ))}
                        </ListEl>
                      );
                    }

                    if (sec.type === 'quote') {
                      return (
                        <blockquote
                          key={sec.id}
                          className="my-7 py-5 px-2 sm:px-6 border-y border-slate-200 dark:border-slate-700 text-center"
                        >
                          <p className="font-['Playfair_Display',Georgia,serif] italic text-xl sm:text-2xl leading-relaxed text-slate-900 dark:text-slate-100">
                            “{renderInlineFormatting(sec.text)}”
                          </p>
                          {sec.caption && (
                            <cite className="block font-['Plus_Jakarta_Sans',sans-serif] text-xs not-italic font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mt-3">
                              — {sec.caption}
                            </cite>
                          )}
                        </blockquote>
                      );
                    }

                    if (sec.type === 'callout') {
                      return (
                        <div
                          key={sec.id}
                          className="my-5 p-4 sm:p-5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 font-['Plus_Jakarta_Sans',sans-serif] text-sm leading-relaxed text-slate-700 dark:text-slate-200"
                        >
                          {renderInlineFormatting(sec.text)}
                        </div>
                      );
                    }

                    if (sec.type === 'image') {
                      return (
                        <figure key={sec.id} className="my-7">
                          <img
                            src={sec.url}
                            alt={sec.caption || activeArticle.title}
                            referrerPolicy="no-referrer"
                            className="w-full rounded-xl object-cover max-h-[420px] border border-slate-200 dark:border-slate-800"
                          />
                          {sec.caption && (
                            <figcaption className="mt-2 text-xs font-['Plus_Jakarta_Sans',sans-serif] text-slate-500 dark:text-slate-400 italic">
                              {sec.caption}
                            </figcaption>
                          )}
                        </figure>
                      );
                    }

                    if (sec.type === 'table') {
                      return (
                        <div key={sec.id} className="my-6 overflow-x-auto font-['Plus_Jakarta_Sans',sans-serif]">
                          <table className="w-full text-xs sm:text-sm border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
                            <tbody>
                              {sec.rows.map((row, rIdx) => (
                                <tr
                                  key={rIdx}
                                  className={
                                    rIdx === 0
                                      ? 'bg-slate-100 dark:bg-slate-800 font-bold text-slate-900 dark:text-white'
                                      : 'border-t border-slate-200 dark:border-slate-800'
                                  }
                                >
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-3 py-2.5">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }

                    return null;
                  });
                })()}
              </div>

              {/* Step-by-Step HowTo Section (matches HowTo JSON-LD) */}
              {activeArticle.seo?.schemaType === 'HowTo' &&
                Array.isArray(activeArticle.seo?.howToSteps) &&
                activeArticle.seo.howToSteps.some((s) => s.title?.trim()) && (
                  <section className="max-w-[68ch] mx-auto mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-4">
                    <h2 className="font-['Playfair_Display',Georgia,serif] font-bold text-xl text-slate-950 dark:text-white">
                      Step-by-Step Guide
                    </h2>
                    <ol className="space-y-3">
                      {activeArticle.seo.howToSteps
                        .filter((s) => s.title?.trim())
                        .map((step, i) => (
                          <li
                            key={step.id || i}
                            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                          >
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              Step {i + 1}: {step.title}
                            </p>
                            {step.description && (
                              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                                {step.description}
                              </p>
                            )}
                          </li>
                        ))}
                    </ol>
                  </section>
                )}

              {/* Key Questions & Answers (matches FAQPage JSON-LD) */}
              {Array.isArray(activeArticle.seo?.faqItems) &&
                activeArticle.seo.faqItems.some((f) => f.question?.trim() && f.answer?.trim()) && (
                  <section className="max-w-[68ch] mx-auto mt-10 pt-6 border-t border-slate-200 dark:border-slate-800 space-y-3">
                    <h2 className="font-['Playfair_Display',Georgia,serif] font-bold text-xl text-slate-950 dark:text-white">
                      Frequently Asked Questions
                    </h2>
                    <div className="space-y-2.5">
                      {activeArticle.seo.faqItems
                        .filter((f) => f.question?.trim() && f.answer?.trim())
                        .map((faq, i) => (
                          <details
                            key={faq.id || i}
                            className="group rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4"
                          >
                            <summary className="cursor-pointer font-bold text-sm text-slate-900 dark:text-white list-none flex items-center justify-between gap-2">
                              <span>{faq.question}</span>
                              <ChevronRight className="w-4 h-4 text-slate-400 group-open:rotate-90 transition-transform shrink-0" />
                            </summary>
                            <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                              {faq.answer}
                            </p>
                          </details>
                        ))}
                    </div>
                  </section>
                )}

              {/* Clean Topic Index / Tags */}
              {Array.isArray(activeArticle.tags) && activeArticle.tags.length > 0 && (
                <div className="max-w-[68ch] mx-auto mt-10 pt-5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <span className="uppercase tracking-wider font-bold text-[11px] text-slate-400">
                    Topics:
                  </span>
                  {activeArticle.tags.map((t, idx) => (
                    <React.Fragment key={t}>
                      <span
                        onClick={() => {
                          setSearchQuery(t);
                          handleSelectHome();
                        }}
                        className="hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer font-semibold"
                      >
                        {t}
                      </span>
                      {idx < activeArticle.tags.length - 1 && (
                        <span className="text-slate-300 dark:text-slate-700">/</span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </article>

            <AdSlotRenderer
              placementKey="article_bottom"
              ads={ads}
              publisherId={settings.adsenseClientId}
            />

            {/* Related Dispatches */}
            {relatedArticles.length > 0 && (
              <section className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <h3 className="font-['Playfair_Display',Georgia,serif] font-extrabold text-xl text-slate-900 dark:text-white">
                    More Dispatches
                  </h3>
                  <button
                    type="button"
                    onClick={handleSelectHome}
                    className="text-xs font-bold text-red-600 hover:underline cursor-pointer"
                  >
                    All Stories
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  {relatedArticles.map((rel) => (
                    <a
                      key={rel.id}
                      href={getPostPublicPath(rel)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleOpenArticle(rel);
                        }
                      }}
                      className="group cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:shadow-md transition-all flex flex-col"
                    >
                      <div className="aspect-16/10 bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <img
                          src={rel.featuredImage}
                          alt={rel.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-4 flex-1 flex flex-col justify-between space-y-2">
                        <div>
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-red-600">
                            {getPostCategoryList(rel).join(' · ')}
                          </span>
                          <h4 className="font-['Playfair_Display',Georgia,serif] font-bold text-sm leading-snug text-slate-900 dark:text-white group-hover:text-red-600 transition-colors line-clamp-2 mt-1">
                            {rel.title}
                          </h4>
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                          <span>{rel.publishedAt}</span>
                          <span>
                            {(rel.views || 0).toLocaleString()} {(rel.views || 0) === 1 ? 'view' : 'views'}
                          </span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              </section>
            )}

            {/* Reader Comments Section */}
            <div className={`p-6 md:p-8 rounded-2xl border shadow-xs space-y-6 ${darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="font-['Playfair_Display',Georgia,serif] font-bold text-xl text-slate-900 dark:text-white">
                  Reader Discussion ({activeArticleComments.length})
                </h3>
                <MessageSquare className="w-4 h-4 text-slate-400" />
              </div>

              {activeArticleComments.length > 0 && (
                <div className="space-y-4">
                  {activeArticleComments.map((c) => (
                    <div
                      key={c.id}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-900 dark:text-white">{c.authorName}</span>
                        <span className="text-slate-400 text-[11px]">{c.createdAt}</span>
                      </div>
                      <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {c.content}
                      </p>
                      {(c.replies || []).map((rep) => (
                        <div
                          key={rep.id}
                          className="mt-2 ml-4 pl-3 border-l-2 border-red-600 text-xs text-slate-600 dark:text-slate-300 space-y-0.5"
                        >
                          <div className="font-bold text-red-700 dark:text-red-400">{rep.author}</div>
                          <p>{rep.content}</p>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {commentSubmitted ? (
                <div className="p-4 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2">
                  <CheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>
                    {commentSubmitted === 'approved'
                      ? 'Thank you! Your comment has been posted.'
                      : 'Thank you! Your comment has been submitted for moderation.'}
                  </span>
                </div>
              ) : (
                <form onSubmit={handlePostComment} className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={commentName}
                      onChange={(e) => setCommentName(e.target.value)}
                      placeholder="Your Full Name *"
                      className="p-3 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                    />
                    <input
                      type="email"
                      value={commentEmail}
                      onChange={(e) => setCommentEmail(e.target.value)}
                      placeholder="Your Email (Optional)"
                      className="p-3 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                    />
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Share your perspective on this report..."
                    className="w-full p-3 border border-slate-200 rounded-xl focus:outline-hidden focus:ring-2 focus:ring-slate-900 dark:bg-slate-800 dark:border-slate-700 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-white font-bold rounded-xl cursor-pointer transition-colors"
                  >
                    Post Comment
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* VIEW 3: NEWSPAPER ENTERPRISE HOMEPAGE DESIGN (100% US / ENGLISH CONTENT) */
          <div className="space-y-10">
            <AdSlotRenderer
              placementKey="home_mobile_top"
              ads={ads}
              publisherId={settings.adsenseClientId}
            />
            {/* 3.1 HERO EDITORIAL LEAD SECTION: 3 Columns (Lead 7 cols + Trending & Opinion 5 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pb-8 border-b border-slate-200 dark:border-slate-800">
              {/* Left Column (7 cols): Main Lead Story + 2 Secondary Leads */}
              <div className="lg:col-span-7 space-y-6">
                {featuredPost && (
                  <a
                    href={getPostPublicPath(featuredPost)}
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        handleOpenArticle(featuredPost);
                      }
                    }}
                    className="group cursor-pointer space-y-3 block"
                  >
                    <div className="relative aspect-16/10 overflow-hidden rounded-xl bg-slate-200 dark:bg-slate-800">
                      <img
                        src={featuredPost.featuredImage}
                        alt={featuredPost.title}
                        className="w-full h-full object-cover group-hover:scale-103 transition-transform duration-500"
                      />
                      <span className="absolute top-3 left-3 px-2.5 py-1 bg-red-600 text-white text-[11px] font-extrabold uppercase rounded-sm shadow-md flex items-center gap-1">
                        <Flame className="w-3 h-3 fill-white" />
                        {featuredPost.isBreaking ? 'BREAKING' : featuredPost.category}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-medium flex-wrap">
                        <span className="text-red-600 font-bold uppercase">
                          {getPostCategoryList(featuredPost).join(' · ')}
                        </span>
                        <span>·</span>
                        <span>By {featuredPost.author.name}</span>
                        <span>·</span>
                        <span>{featuredPost.publishedAt}</span>
                      </div>

                      <h2 className="text-2xl sm:text-3xl font-serif font-black leading-tight text-slate-950 dark:text-white group-hover:text-red-600 transition-colors">
                        {featuredPost.title}
                      </h2>

                      <p className="text-sm text-slate-600 dark:text-slate-400 line-clamp-3 leading-relaxed">
                        {featuredPost.excerpt}
                      </p>
                    </div>
                  </a>
                )}

                {/* 2 Secondary Spotlight Stories */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800">
                  {secondaryLeads.map((post) => (
                    <a
                      key={post.id}
                      href={getPostPublicPath(post)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleOpenArticle(post);
                        }
                      }}
                      className="group cursor-pointer space-y-2 block"
                    >
                      <div className="aspect-16/10 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                        <img
                          src={post.featuredImage}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-red-600 uppercase">
                          {getPostCategoryList(post).join(' · ')}
                        </span>
                        <h3 className="font-serif font-bold text-sm leading-snug group-hover:text-red-600 transition-colors line-clamp-2">
                          {post.title}
                        </h3>
                        <p className="text-xs text-slate-500 line-clamp-2">{post.excerpt}</p>
                      </div>
                    </a>
                  ))}
                </div>
              </div>

              {/* Right Column (5 cols): Ranked Top 5 Most Read + Editor's Pick + Ad */}
              <div className="lg:col-span-5 space-y-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800 lg:pl-8">
                {/* Most Read (Trending Stories) */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b-2 border-red-600">
                    <h3 className="font-serif font-black text-lg text-slate-900 dark:text-white flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-red-600" />
                      Trending Stories
                    </h3>
                    <span className="text-[11px] font-bold text-slate-400 uppercase">Top 5</span>
                  </div>

                  <div className="space-y-4">
                    {mostReadPosts.map((post, idx) => (
                      <a
                        key={post.id}
                        href={getPostPublicPath(post)}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            handleOpenArticle(post);
                          }
                        }}
                        className="group flex items-start gap-4 cursor-pointer pb-3 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
                      >
                        <span className="font-serif font-black text-2xl text-slate-300 dark:text-slate-700 group-hover:text-red-600 transition-colors w-7 shrink-0">
                          0{idx + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase">
                            {getPostCategoryList(post).join(' · ')} · {post.publishedAt}
                          </span>
                          <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white group-hover:text-red-600 transition-colors line-clamp-2 leading-snug">
                            {post.title}
                          </h4>
                        </div>
                      </a>
                    ))}
                  </div>
                </div>

                {/* Sidebar Ad Placement Top */}
                <AdSlotRenderer
                  placementKey="home_sidebar_top"
                  ads={ads}
                  publisherId={settings.adsenseClientId}
                />

                {/* Editorial Quote / Opinion Spotlight */}
                {opinionPost && (
                  <div className="p-4 rounded-xl bg-amber-50/60 dark:bg-slate-900/60 border border-amber-200 dark:border-slate-800 space-y-2">
                    <span className="text-[10px] font-extrabold uppercase text-amber-800 dark:text-amber-400 tracking-wider">
                      Editorial Perspective & Analysis
                    </span>
                    <p className="font-serif italic text-xs leading-relaxed text-slate-800 dark:text-slate-300">
                      "{opinionPost.subtitle || opinionPost.excerpt}"
                    </p>
                    <div className="flex items-center gap-2 pt-1 text-xs">
                      <img
                        src={opinionPost.author.avatar}
                        alt={opinionPost.author.name}
                        className="w-7 h-7 rounded-full object-cover"
                      />
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{opinionPost.author.name}</p>
                        <p className="text-[10px] text-slate-500">Alif News 24 Editorial Board</p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Sidebar Ad Placement Bottom */}
                <AdSlotRenderer
                  placementKey="home_sidebar_bottom"
                  ads={ads}
                  publisherId={settings.adsenseClientId}
                />
              </div>
            </div>

            {/* 3.2 THEMATIC SECTION 1: BUSINESS & ECONOMY (2 POSTS PER LINE) */}
            {businessPosts.length > 0 && (
              <div className="space-y-4 pt-4">
                <div className="flex items-center justify-between pb-2 border-b-2 border-sky-600">
                  <h3 className="font-serif font-black text-xl text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-600"></span>
                    Wall Street & US Economy (Business & Markets)
                  </h3>
                  <a
                    href="/category/business"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        handleSelectCategory('Business');
                      }
                    }}
                    className="text-xs font-bold text-sky-600 hover:text-sky-700 flex items-center gap-1 cursor-pointer"
                  >
                    <span>View More</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {businessPosts.map((post) => (
                    <a
                      key={post.id}
                      href={getPostPublicPath(post)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleOpenArticle(post);
                        }
                      }}
                      className="group cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 shadow-2xs hover:shadow-md transition-all flex flex-col sm:flex-row"
                    >
                      <div className="sm:w-2/5 aspect-16/10 sm:aspect-auto overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                        <img
                          src={post.featuredImage}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-bold text-sky-600 uppercase">
                            Markets & Policy
                          </span>
                          <h4 className="font-serif font-bold text-sm sm:text-base group-hover:text-sky-600 transition-colors line-clamp-2 mt-1">
                            {post.title}
                          </h4>
                          <p className="text-xs text-slate-500 line-clamp-2 mt-1.5">{post.excerpt}</p>
                        </div>
                        <div className="pt-2 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80 tabular-nums">
                          <span>{post.publishedAt}</span>
                          <span>{(post.views || 0).toLocaleString()} {(post.views || 0) === 1 ? 'view' : 'views'}</span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* 3.3 THEMATIC SECTION 2: TECHNOLOGY & INNOVATION (2 POSTS PER LINE) */}
            {techPosts.length > 0 && (
              <div className="space-y-4 pt-6">
                <div className="flex items-center justify-between pb-2 border-b-2 border-emerald-600">
                  <h3 className="font-serif font-black text-xl text-slate-900 dark:text-white flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-600"></span>
                    Silicon Valley, Tech & Science
                  </h3>
                  <a
                    href="/category/technology"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        handleSelectCategory('Technology');
                      }
                    }}
                    className="text-xs font-bold text-emerald-600 hover:text-emerald-700 flex items-center gap-1 cursor-pointer"
                  >
                    <span>View More</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {techPosts.map((post) => (
                    <a
                      key={post.id}
                      href={getPostPublicPath(post)}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleOpenArticle(post);
                        }
                      }}
                      className="group cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 shadow-2xs hover:shadow-md transition-all flex flex-col sm:flex-row"
                    >
                      <div className="sm:w-2/5 aspect-16/10 sm:aspect-auto overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                        <img
                          src={post.featuredImage}
                          alt={post.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>
                      <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-bold text-emerald-600 uppercase">
                            Innovation & Science
                          </span>
                          <h4 className="font-serif font-bold text-sm sm:text-base group-hover:text-emerald-600 transition-colors line-clamp-2 mt-1">
                            {post.title}
                          </h4>
                          <p className="text-xs text-slate-500 line-clamp-2 mt-1.5">{post.excerpt}</p>
                        </div>
                        <div className="pt-2 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80 tabular-nums">
                          <span>{post.publishedAt}</span>
                          <span>{(post.views || 0).toLocaleString()} {(post.views || 0) === 1 ? 'view' : 'views'}</span>
                        </div>
                      </div>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* 3.4 ALL STORIES GRID (2 POSTS PER LINE) */}
            <div className="space-y-4 pt-6 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <h3 className="font-serif font-black text-xl text-slate-900 dark:text-white">
                  Top National & Global Dispatches
                </h3>
                <span className="text-xs text-slate-500 font-medium">
                  {displayedGridPosts.length} articles displayed
                </span>
              </div>

              {displayedGridPosts.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                  <p className="font-serif font-bold text-lg text-slate-800 dark:text-white">
                    No {COUNTRY_EDITIONS[activeCountry].label} stories published yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Articles targeted to {COUNTRY_EDITIONS[activeCountry].fullName} will appear exclusively in this edition.
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {displayedGridPosts.map((post) => (
                      <a
                        key={post.id}
                        href={getPostPublicPath(post)}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            handleOpenArticle(post);
                          }
                        }}
                        className="group cursor-pointer rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900 hover:shadow-md transition-all flex flex-col sm:flex-row"
                      >
                        <div className="sm:w-2/5 aspect-16/10 sm:aspect-auto overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                          <img
                            src={post.featuredImage}
                            alt={post.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                        <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                          <div>
                            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 gap-2">
                              <span className="text-red-600 uppercase truncate">
                                {getPostCategoryList(post).join(' · ')}
                              </span>
                              <span className="shrink-0">{post.publishedAt}</span>
                            </div>
                            <h4 className="font-serif font-bold text-sm sm:text-base leading-snug group-hover:text-red-600 transition-colors line-clamp-2 mt-1">
                              {post.title}
                            </h4>
                            <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed mt-1.5">{post.excerpt}</p>
                          </div>
                          <div className="pt-2 text-[10px] text-slate-400 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 tabular-nums">
                            <span>By {post.author.name}</span>
                            <span>{(post.views || 0).toLocaleString()} {(post.views || 0) === 1 ? 'view' : 'views'}</span>
                          </div>
                        </div>
                      </a>
                    ))}
                  </div>
                  {canLoadMore && (
                    <div className="pt-4 flex justify-center">
                      <button
                        type="button"
                        disabled={loadingMorePosts}
                        onClick={handleLoadMorePosts}
                        className="px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-red-600 hover:bg-red-600 dark:hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold transition-colors cursor-pointer shadow-xs"
                      >
                        {loadingMorePosts ? 'Loading...' : 'Load More Articles'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* 3.5 NEWSLETTER SUBSCRIPTION BANNER */}
            <div className="rounded-2xl p-8 bg-slate-900 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-lg">
              <div className="space-y-2 text-center md:text-left">
                <div className="flex items-center gap-2 justify-center md:justify-start text-red-500 font-extrabold text-xs uppercase tracking-wider">
                  <Mail className="w-4 h-4" />
                  <span>Daily Morning Wire Briefing</span>
                </div>
                <h3 className="font-serif font-black text-2xl tracking-tight">
                  The Nation's Most Essential News in Your Inbox
                </h3>
                <p className="text-xs text-slate-400 max-w-lg">
                  Start your day with investigative reporting, market data, and political analysis from Washington and beyond delivered straight to your email every morning.
                </p>
              </div>

              {newsletterSubscribed ? (
                <div className="px-6 py-3 bg-emerald-500/20 border border-emerald-500 text-emerald-300 rounded-xl text-xs font-bold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-400" />
                  <span>Thank you! You have successfully subscribed to the Daily Wire.</span>
                </div>
              ) : (
                <form
                  onSubmit={handleNewsletterSubmit}
                  className="flex items-center gap-2 w-full md:w-auto"
                >
                  <input
                    type="email"
                    required
                    value={newsletterEmail}
                    onChange={(e) => setNewsletterEmail(e.target.value)}
                    placeholder="Enter your email address..."
                    className="px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white text-xs focus:outline-hidden focus:ring-2 focus:ring-red-600 w-full sm:w-64"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition-colors cursor-pointer shrink-0"
                  >
                    Subscribe
                  </button>
                </form>
              )}
            </div>
          </div>
        )}
      </main>

      {/* 7. DYNAMIC ADMIN-MANAGED NEWSPAPER FOOTER */}
      <footer className="mt-16 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-4 gap-8">
          {/* Column 1: Brand & Editorial Policy */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center justify-center w-9 h-9 bg-gradient-to-br from-red-600 to-rose-700 rounded-xl text-white font-serif font-black text-xl shadow-xs">
                A
              </div>
              <div className="font-serif font-black text-2xl text-slate-950 dark:text-white flex items-center gap-1.5">
                <span>ALIF</span>
                <span className="text-red-600 font-sans font-extrabold">NEWS</span>
                <span className="text-sm px-1.5 py-0.5 bg-red-600 text-white font-sans rounded-md font-black">24</span>
                <span className="self-start mt-0.5 px-1.5 py-0.5 bg-red-600 text-white rounded-md text-[9px] font-sans font-black uppercase tracking-wider leading-none shadow-2xs">
                  {COUNTRY_EDITIONS[activeCountry].label}
                </span>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              {footerConfig.aboutText}
            </p>
            <p className="text-[11px] text-slate-400 font-medium">
              {footerConfig.publisherText}
            </p>
          </div>

          {/* Dynamic Footer Columns controlled from Admin -> Appearance -> Footer Menu */}
          {(footerConfig.columns || []).map((col) => (
            <div key={col.id} className="space-y-2.5">
              <h4 className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                {col.title}
              </h4>
              <div className="space-y-1.5 text-xs">
                {col.items
                  .filter((item) => {
                    if (!item.url.startsWith('/category/')) return true;
                    const catSlug = item.url.replace('/category/', '').trim();
                    return posts.some((p) => postHasCategory(p, catSlug));
                  })
                  .map((item) => {
                    const cleanUrl = (item.url || '/').trim();
                    const isAdminTrigger = cleanUrl === '#login' || cleanUrl === '/admin';
                    if (isAdminTrigger) {
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleFooterLinkClick(cleanUrl)}
                          className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                        >
                          {item.label}
                        </button>
                      );
                    }
                    const isExternal = cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://');
                    return (
                      <a
                        key={item.id}
                        href={cleanUrl}
                        target={isExternal || cleanUrl === '/rss' || cleanUrl === '/rss.xml' ? '_blank' : undefined}
                        rel={isExternal || cleanUrl === '/rss' || cleanUrl === '/rss.xml' ? 'noopener noreferrer' : undefined}
                        onClick={(e) => {
                          if (!isExternal && cleanUrl !== '/rss' && cleanUrl !== '/rss.xml' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            handleFooterLinkClick(cleanUrl);
                          }
                        }}
                        className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                      >
                        {item.label}
                      </a>
                    );
                  })}
                {col.id === 'col-2' &&
                  !col.items.some((it) => it.url.includes('editorial-policy')) && (
                    <a
                      href="/page/editorial-policy"
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleSelectPage(
                            pages.find((p) => p.slug === 'editorial-policy') ||
                              BUILTIN_POLICY_PAGES_BY_SLUG['editorial-policy']
                          );
                        }
                      }}
                      className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                    >
                      Editorial Policy
                    </a>
                  )}
                {col.id === 'col-2' &&
                  !col.items.some((it) => it.url.includes('corrections-policy')) && (
                    <a
                      href="/page/corrections-policy"
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleSelectPage(
                            pages.find((p) => p.slug === 'corrections-policy') ||
                              BUILTIN_POLICY_PAGES_BY_SLUG['corrections-policy']
                          );
                        }
                      }}
                      className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                    >
                      Corrections Policy
                    </a>
                  )}
                {col.id === 'col-2' &&
                  !col.items.some((it) => it.url.includes('/author/alif-sheen')) && (
                    <a
                      href="/author/alif-sheen"
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          handleOpenAuthor(ALIF_SHEEN_AUTHOR.slug);
                        }
                      }}
                      className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                    >
                      Alif Sheen (Chief Editor)
                    </a>
                  )}
                {col.id === 'col-2' &&
                  footerPages
                    .filter(
                      (fp) =>
                        fp.slug !== 'editorial-policy' &&
                        fp.slug !== 'corrections-policy' &&
                        !col.items.some((it) => it.url.includes(fp.slug))
                    )
                    .map((page) => (
                      <a
                        key={page.id}
                        href={`/page/${encodeURIComponent(page.slug)}`}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            handleSelectPage(page);
                          }
                        }}
                        className="block text-left hover:text-red-600 transition-colors cursor-pointer"
                      >
                        {page.title}
                      </a>
                    ))}
                {col.id === 'col-2' && (
                  <a
                    href="/affiliated-produts"
                    onClick={(e) => {
                      if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                        e.preventDefault();
                        handleOpenAffiliateStore();
                      }
                    }}
                    className="block text-left hover:text-red-600 transition-colors cursor-pointer font-semibold text-amber-700 dark:text-amber-400"
                  >
                    Recommended Amazon Products
                  </a>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Bottom Copyright bar (Discreet Edition trigger) */}
        <div className="border-t border-slate-200 dark:border-slate-800 py-4 px-4 sm:px-8 bg-slate-50 dark:bg-slate-950 text-slate-400 text-xs">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <p>{footerConfig.copyrightText}</p>
            <div className="flex items-center gap-3">
              {isAdminAuthenticated ? (
                <>
                  <button
                    onClick={onBackToAdmin}
                    className="text-sky-600 hover:text-sky-500 font-semibold cursor-pointer"
                  >
                    Editorial Workspace
                  </button>
                  <button
                    onClick={onLogoutAdmin}
                    className="text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <button
                  onClick={onOpenAdminLogin}
                  className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 transition-colors cursor-pointer text-[11px]"
                >
                  US Bureau · Edition v24.1
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* Mobile Sticky Bottom Ad Slot (if active & configured) */}
      {!stickyAdDismissed &&
        ads.some(
          (a) =>
            a.key === 'global_sticky_bottom' &&
            a.status === 'Active' &&
            ((a.type === 'Image' && Boolean(a.imageUrl?.trim())) ||
              Boolean((a.customCode || '').replace(/<!--[\s\S]*?-->/g, '').trim()))
        ) && (
          <div className="fixed bottom-0 inset-x-0 z-40 md:hidden bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-3 py-2 shadow-lg">
            <button
              type="button"
              onClick={() => setStickyAdDismissed(true)}
              className="absolute -top-6 right-2 bg-slate-900 text-white rounded-t-lg px-2 py-0.5 text-[10px] font-bold cursor-pointer"
              aria-label="Close advertisement"
            >
              ✕
            </button>
            <AdSlotRenderer
              placementKey="global_sticky_bottom"
              ads={ads}
              publisherId={settings.adsenseClientId}
            />
          </div>
        )}
    </div>
  );
};
