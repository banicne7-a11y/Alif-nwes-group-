/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Header } from './components/layout/Header';
import { Sidebar } from './components/layout/Sidebar';
import { DashboardView } from './components/dashboard/DashboardView';
import { PostsView } from './components/posts/PostsView';
import { AdvancedEditorView } from './components/editor/AdvancedEditorView';
import { AiNewsAssistantView } from './components/ai/AiNewsAssistantView';
import { BreakingTrendingView } from './components/breaking/BreakingTrendingView';
import { AdPlacementsView } from './components/ads/AdPlacementsView';
import { MediaLibraryView } from './components/media/MediaLibraryView';
import { CategoriesView } from './components/categories/CategoriesView';
import { PagesView } from './components/pages/PagesView';
import { UsersView } from './components/users/UsersView';
import { CommentsView } from './components/comments/CommentsView';
import { SeoManagerView } from './components/seo/SeoManagerView';
import { AnalyticsView } from './components/analytics/AnalyticsView';
import { NewsletterView } from './components/newsletter/NewsletterView';
import { AdvancedToolsView } from './components/advanced/AdvancedToolsView';
import { AppearanceView } from './components/appearance/AppearanceView';
import { SecurityBackupView } from './components/security/SecurityBackupView';
import { SettingsView } from './components/settings/SettingsView';
import { AffiliateManagerView } from './components/affiliate/AffiliateManagerView';
import { PortfolioShowcaseView } from './components/portfolio/PortfolioShowcaseView';
import { DemoPortfolioManagerView } from './components/portfolio/DemoPortfolioManagerView';
import { PublicWebsiteView } from './components/website/PublicWebsiteView';
import { ToastContainer } from './components/common/ToastContainer';
import { FirebaseQuotaBanner } from './components/common/FirebaseQuotaBanner';
import { db } from './services/db';
import { Post } from './types';
import { parseCurrentRoute, navigateTo, replaceRoute } from './services/router';
import { getPostPublicPath, COUNTRY_EDITIONS } from './utils/countryEditions';
import { findAffiliateProductByParam, getAffiliateProductPath } from './utils/affiliateUrl';
import {
  updatePageSeo,
  applyPostSeoToHead,
  applyHomeSeoToHead,
  matchClientRedirectRule,
  applyGoogleVerificationTag,
  applyAdSenseVerificationTags,
  applyAmazonOneLinkScript,
} from './services/seo';
import { authService } from './services/auth';
import { auth, onAuthStateChanged } from './services/firebase';
import { isFirebaseAdminUser } from './services/firestoreSync';
import { AdminLoginModal } from './components/auth/AdminLoginModal';
import { toast } from './services/toast';
import { ALIF_SHEEN_AUTHOR } from './data/editorialContent';
import { maybeRunAutoDailyBackup } from './services/dailyBackup';
import {
  copyAllFirebaseToSupabase,
  verifyFirebaseAndSupabaseCounts,
} from './services/supabaseMigration';

export default function App() {
  const initialRoute = parseCurrentRoute();

  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(() => authService.isAuthenticated());
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [firebaseAuthChecked, setFirebaseAuthChecked] = useState(false);
  const [isFirebaseConnected, setIsFirebaseConnected] = useState(() => isFirebaseAdminUser());

  const [currentView, setCurrentView] = useState(() => {
    if (initialRoute.type === 'admin') return initialRoute.view || 'dashboard';
    return 'dashboard';
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);

  // ALWAYS default to public website for all incoming visitors, UNLESS the URL is explicitly /admin AND they are already logged in
  const [isWebsiteMode, setIsWebsiteMode] = useState(() => {
    if (initialRoute.type === 'admin') {
      return !authService.isAuthenticated();
    }
    return true;
  });

  const [currentLanguage, setCurrentLanguage] = useState('English');
  const [darkMode, setDarkMode] = useState(false);

  // Cross-view state (editing a post or previewing)
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [editorExpressDefault, setEditorExpressDefault] = useState(false);
  const [previewArticle, setPreviewArticle] = useState<Post | null>(() => {
    if (initialRoute.type === 'article') {
      const found = db.getPosts().find((p) => p.slug === initialRoute.slug || p.id === initialRoute.slug);
      return found || null;
    }
    return null;
  });

  const [previewPage, setPreviewPage] = useState<any>(() => {
    if (initialRoute.type === 'page') {
      const found = db.getPages().find((p) => p.slug === initialRoute.slug || p.id === initialRoute.slug);
      return found || null;
    }
    return null;
  });

  const [postsFilterParam, setPostsFilterParam] = useState<any>('all');
  const [, setDbRevision] = useState(0);
  const [pendingSyncCount, setPendingSyncCount] = useState(() => db.getPendingSyncCount());
  const [isSyncingPending, setIsSyncingPending] = useState(false);

  // Synchronize browser address bar, real-time Firestore state, and SEO meta tags
  React.useEffect(() => {
    if (parseCurrentRoute().type !== 'portfolio') {
      applyGoogleVerificationTag();
      applyAdSenseVerificationTags();
      applyAmazonOneLinkScript();
    }

    const handleSync = () => {
      const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
      if (!currentPath.startsWith('/admin') && !currentPath.startsWith('/p/')) {
        const matchedRule = matchClientRedirectRule(currentPath);
        if (matchedRule && matchedRule.type !== '410' && matchedRule.targetUrl) {
          if (matchedRule.targetUrl.startsWith('http')) {
            window.location.replace(matchedRule.targetUrl);
            return;
          } else if (matchedRule.targetUrl !== currentPath) {
            replaceRoute(matchedRule.targetUrl);
            return;
          }
        }
      }

      const route = parseCurrentRoute();
      if (route.type === 'portfolio') {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        return;
      }
      if (route.type === 'admin') {
        if (!authService.isAuthenticated()) {
          setIsWebsiteMode(true);
          setIsLoginModalOpen(true);
          updatePageSeo({ title: 'Editorial Desk', metaRobots: 'noindex, nofollow' });
        } else {
          setIsWebsiteMode(false);
          setCurrentView(route.view || 'dashboard');
          setPreviewArticle(null);
          setPreviewPage(null);
          updatePageSeo({ title: `Editorial Workspace - ${route.view || 'Dashboard'}`, metaRobots: 'noindex, nofollow' });
        }
      } else if (route.type === 'article') {
        const found = db.getPosts().find((p) => p.slug === route.slug || p.id === route.slug);
        if (found) {
          if (found.seo?.redirectUrl?.trim()) {
            const target = found.seo.redirectUrl.trim();
            if (target.startsWith('http')) {
              window.location.replace(target);
              return;
            } else if (target !== currentPath) {
              replaceRoute(target);
              return;
            }
          }
          setIsWebsiteMode(true);
          setPreviewArticle(found);
          setPreviewPage(null);
          applyPostSeoToHead(found);
        }
      } else if (route.type === 'author') {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        const origin = (typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online')
          .replace(/^http:\/\/(?:www\.)?official1\.online$/i, 'https://www.official1.online')
          .replace(/^https?:\/\/official1\.online$/i, 'https://www.official1.online');
        const isAlif = route.slug === ALIF_SHEEN_AUTHOR.slug || route.slug.includes('alif');
        const aName = isAlif ? ALIF_SHEEN_AUTHOR.name : route.slug.replace(/-/g, ' ');
        updatePageSeo({
          title: `${aName} — ${isAlif ? ALIF_SHEEN_AUTHOR.role : 'Author'}`,
          description: isAlif ? ALIF_SHEEN_AUTHOR.bio : `Articles by ${aName} on Alif News 24.`,
          canonicalUrl: `${origin}/author/${encodeURIComponent(isAlif ? ALIF_SHEEN_AUTHOR.slug : route.slug)}`,
        });
      } else if (route.type === 'page') {
        const found = db.getPages().find((p) => p.slug === route.slug || p.id === route.slug);
        if (found) {
          setIsWebsiteMode(true);
          setPreviewPage(found);
          setPreviewArticle(null);
          updatePageSeo({
            title: found.seoTitle || found.title,
            description: found.seoDescription || found.title,
          });
        }
      } else if (route.type === 'country') {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        const meta = COUNTRY_EDITIONS[route.country];
        applyHomeSeoToHead(meta.tagline);
      } else if (route.type === 'category') {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online';
        const catObj = db.getCategories().find(
          (c) => c.slug.toLowerCase() === route.slug.toLowerCase() || c.name.toLowerCase() === route.slug.toLowerCase()
        );
        const canonicalSlug = (catObj?.slug || route.slug || '')
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');
        updatePageSeo({
          title: catObj?.metaTitle || `${catObj?.name || route.slug.toUpperCase()} News & Analysis`,
          description: catObj?.metaDescription || `Latest verified ${catObj?.name || route.slug} news, reports, and in-depth analysis.`,
          canonicalUrl: canonicalSlug ? `${origin}/category/${encodeURIComponent(canonicalSlug)}` : undefined,
        });
      } else if (route.type === 'affiliate') {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online';
        if (route.productSlug) {
          const matchedProduct = findAffiliateProductByParam(db.getAffiliateProducts(), route.productSlug);
          if (matchedProduct) {
            const plainDesc = (matchedProduct.description || '')
              .replace(/\[([^\]\n]+)\]\([^)]+\)/g, '$1')
              .replace(/^\|(?:\s*:?-{2,}:?\s*\|)+\s*$/gm, ' ')
              .replace(/\|/g, ' ')
              .replace(/#{1,6}\s*/g, '')
              .replace(/\*\*([^*]+)\*\*/g, '$1')
              .replace(/\*([^*]+)\*/g, '$1')
              .replace(/^\s*[-*•]\s+/gm, '')
              .replace(/\s+/g, ' ')
              .trim();
            const cleanMetaDesc =
              plainDesc.length > 160
                ? `${plainDesc.slice(0, 159).trim()}…`
                : plainDesc ||
                  `Recommended ${matchedProduct.category} pick on Alif News 24. View full product details and verified Amazon listing.`;
            const canonicalUrl = `${origin}${getAffiliateProductPath(matchedProduct)}`;
            const numericPrice = (matchedProduct.price || '').replace(/[^0-9.]/g, '');
            const ratingNum = Number(matchedProduct.rating || 0);
            const reviewNum = Math.round(Number(matchedProduct.reviewCount || 0));
            const rawProductImg = matchedProduct.imageUrl || '';
            const apiMediaMatch = rawProductImg.match(/^(?:https?:\/\/[^/]+)?\/api\/media\?id=([a-zA-Z0-9_-]+)/i);
            const resolvedProductImg = apiMediaMatch?.[1]
              ? `${origin}/media/${encodeURIComponent(apiMediaMatch[1])}.jpg`
              : rawProductImg.startsWith('/')
              ? `${origin}${rawProductImg}`
              : rawProductImg || undefined;
            const rawSchemaName = String(matchedProduct.title || '').replace(/\s+/g, ' ').trim();
            const schemaProductName =
              rawSchemaName.length > 150
                ? `${rawSchemaName.slice(0, rawSchemaName.lastIndexOf(' ', 149) > 90 ? rawSchemaName.lastIndexOf(' ', 149) : 149).trim()}`
                : rawSchemaName;
            const priceValidUntil = `${new Date().getFullYear() + 1}-12-31`;
            const productJsonLd: Record<string, any> = {
              '@context': 'https://schema.org',
              '@type': 'Product',
              name: schemaProductName,
              description: cleanMetaDesc,
              image: resolvedProductImg,
              sku: matchedProduct.asin || matchedProduct.id,
              brand: matchedProduct.brand ? { '@type': 'Brand', name: matchedProduct.brand } : undefined,
              category: matchedProduct.category,
              url: canonicalUrl,
              offers: numericPrice
                ? {
                    '@type': 'Offer',
                    price: numericPrice,
                    priceCurrency: 'USD',
                    priceValidUntil,
                    itemCondition: 'https://schema.org/NewCondition',
                    availability: 'https://schema.org/InStock',
                    url: matchedProduct.amazonUrl,
                    shippingDetails: {
                      '@type': 'OfferShippingDetails',
                      shippingRate: {
                        '@type': 'MonetaryAmount',
                        value: 0,
                        currency: 'USD',
                      },
                      shippingDestination: {
                        '@type': 'DefinedRegion',
                        addressCountry: 'US',
                      },
                      deliveryTime: {
                        '@type': 'ShippingDeliveryTime',
                        handlingTime: {
                          '@type': 'QuantitativeValue',
                          minValue: 0,
                          maxValue: 2,
                          unitCode: 'DAY',
                        },
                        transitTime: {
                          '@type': 'QuantitativeValue',
                          minValue: 1,
                          maxValue: 5,
                          unitCode: 'DAY',
                        },
                      },
                    },
                    hasMerchantReturnPolicy: {
                      '@type': 'MerchantReturnPolicy',
                      applicableCountry: 'US',
                      returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
                      merchantReturnDays: 30,
                      returnMethod: 'https://schema.org/ReturnByMail',
                      returnFees: 'https://schema.org/FreeReturn',
                    },
                  }
                : undefined,
              aggregateRating:
                ratingNum > 0 && reviewNum > 0
                  ? {
                      '@type': 'AggregateRating',
                      ratingValue: ratingNum.toFixed(1),
                      reviewCount: reviewNum,
                      bestRating: '5',
                      worstRating: '1',
                    }
                  : undefined,
            };
            updatePageSeo({
              title: `${matchedProduct.title}${matchedProduct.price ? ` (${matchedProduct.price})` : ''}`,
              description: cleanMetaDesc,
              ogImage: matchedProduct.imageUrl || undefined,
              canonicalUrl,
              jsonLd: productJsonLd,
            });
          } else if (db.isAffiliateSyncReady()) {
            updatePageSeo({
              title: 'Recommended Amazon Product Details',
              description:
                'Curated Amazon product pick and editorial overview on Alif News 24.',
              canonicalUrl: `${origin}/affiliated-produts/${encodeURIComponent(route.productSlug)}`,
            });
          }
        } else {
          updatePageSeo({
            title: 'Recommended Amazon Products & Gear',
            description:
              'Curated Amazon product picks, electronics, workspace gear, and essentials recommended by Alif News 24.',
            canonicalUrl: `${origin}/affiliated-produts`,
          });
        }
      } else {
        setIsWebsiteMode(true);
        setPreviewArticle(null);
        setPreviewPage(null);
        const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.official1.online';
        applyHomeSeoToHead(undefined, undefined, `${origin}/`);
      }
    };

    handleSync();

    const unsubscribeDb = db.subscribe(() => {
      setDbRevision((r) => r + 1);
      setPendingSyncCount(db.getPendingSyncCount());
      const route = parseCurrentRoute();
      if (route.type !== 'portfolio') {
        applyGoogleVerificationTag();
        applyAdSenseVerificationTags();
        applyAmazonOneLinkScript();
      }
      const prunedCount = db.runOneTimeAdminEmptyCategoryPrune();
      if (prunedCount > 0) {
        toast.info(`${prunedCount}টি খালি ক্যাটাগরি সরানো হয়েছে—এখন শুধু পোস্ট থাকা ক্যাটাগরিগুলোই রয়েছে।`);
      }
      if (route.type === 'article' || route.type === 'page' || route.type === 'affiliate') {
        handleSync();
      }
    });

    window.addEventListener('popstate', handleSync);
    window.addEventListener('app:route-changed', handleSync);

    const handleAuthEvent = (e: any) => {
      const isAuthed = !!e.detail?.isAuthenticated;
      setIsAdminAuthenticated(isAuthed);
    };
    window.addEventListener('app:auth-changed', handleAuthEvent);

    let lastAuthWarn = 0;
    const handleFirebaseAuthRequired = () => {
      const now = Date.now();
      if (now - lastAuthWarn > 4000) {
        lastAuthWarn = now;
        toast.error('লাইভ সাইটে সেভ করতে Google দিয়ে পুনরায় Sign In করুন (Firebase সেশন শেষ হয়ে গেছে)।');
        setIsLoginModalOpen(true);
      }
    };
    window.addEventListener('app:firebase-auth-required', handleFirebaseAuthRequired);

    const unsubAuth = onAuthStateChanged(auth, async () => {
      setFirebaseAuthChecked(true);
      const isConnected = isFirebaseAdminUser();
      setIsFirebaseConnected(isConnected);
      if (isConnected) {
        if (db.getPendingSyncCount() > 0) {
          const flushRes = await db.syncPendingItemsToCloud();
          setPendingSyncCount(db.getPendingSyncCount());
          if (flushRes.synced > 0) {
            toast.success(`✅ অপেক্ষমাণ ${flushRes.synced}টি আইটেম সফলভাবে ক্লাউডে সেভ হয়েছে!`);
          }
        }
        const prunedCount = db.runOneTimeAdminEmptyCategoryPrune();
        if (prunedCount > 0) {
          toast.info(`${prunedCount}টি খালি ক্যাটাগরি সরানো হয়েছে—এখন শুধু পোস্ট থাকা ক্যাটাগরিগুলোই রয়েছে।`);
        }
      }
    });

    return () => {
      unsubscribeDb();
      unsubAuth();
      window.removeEventListener('popstate', handleSync);
      window.removeEventListener('app:route-changed', handleSync);
      window.removeEventListener('app:auth-changed', handleAuthEvent);
      window.removeEventListener('app:firebase-auth-required', handleFirebaseAuthRequired);
    };
  }, []);

  // Automatically create today's downloadable article backup once per day when Admin Panel is opened
  React.useEffect(() => {
    if (isWebsiteMode || !isAdminAuthenticated || !firebaseAuthChecked) return;
    let cancelled = false;
    maybeRunAutoDailyBackup()
      .then((meta) => {
        if (!cancelled && meta) {
          toast.success(
            `Daily backup ready (${meta.backupDate}): ${meta.articleCount} articles saved. Download from Security & Backup.`
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isWebsiteMode, isAdminAuthenticated, firebaseAuthChecked]);

  // Automatically sync missing Firebase articles/collections to Supabase when admin opens panel (read-only on Firebase)
  const autoSyncCheckedRef = React.useRef(false);
  React.useEffect(() => {
    if (
      autoSyncCheckedRef.current ||
      isWebsiteMode ||
      !isAdminAuthenticated ||
      !firebaseAuthChecked ||
      !isFirebaseConnected
    ) {
      return;
    }
    autoSyncCheckedRef.current = true;
    let cancelled = false;

    (async () => {
      try {
        const countRes = await verifyFirebaseAndSupabaseCounts();
        if (cancelled || !countRes.ok || countRes.quotaHit) return;
        const postsRow = countRes.rows.find((r) => r.collection === 'posts');
        const needsPostsSync =
          postsRow &&
          postsRow.firebaseCount !== null &&
          postsRow.supabaseCount !== null &&
          postsRow.supabaseCount < postsRow.firebaseCount;
        const needsOtherCoreSync = countRes.rows.some(
          (r) =>
            (r.collection === 'categories' ||
              r.collection === 'pages' ||
              r.collection === 'config') &&
            r.firebaseCount !== null &&
            r.supabaseCount !== null &&
            r.supabaseCount < r.firebaseCount
        );
        if (!needsPostsSync && !needsOtherCoreSync) return;

        toast.info('Firebase থেকে বাকি আর্টিকেলগুলো অটোমেটিক Supabase-এ আনা হচ্ছে...');
        const copyRes = await copyAllFirebaseToSupabase(() => {}, {
          includeMedia: false,
          startFresh: true,
        });
        if (cancelled) return;
        if (copyRes.ok && copyRes.copiedTotal > 0) {
          toast.success(
            `✅ সফল! ${copyRes.copiedTotal}টি ডকুমেন্ট অটোমেটিক Supabase-এ কপি হয়েছে (Firebase ডেটা অক্ষত আছে)।`
          );
        } else if (copyRes.quotaHit) {
          toast.error('Firebase দৈনিক রিড লিমিট শেষ হয়েছে। রিসেটের পর আবার চেষ্টা হবে।');
        }
      } catch {
        // Non-fatal: manual tool remains available under Security & Backup
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isWebsiteMode, isAdminAuthenticated, firebaseAuthChecked, isFirebaseConnected]);

  const handleNavigate = (view: string, subParam?: any) => {
    if (view === 'editor') {
      setEditorExpressDefault(!!subParam?.express);
      if (subParam?.isNew) {
        setEditingPost(null);
      } else if (subParam) {
        setEditingPost(subParam);
      }
    } else if (view === 'posts' && subParam?.filter) {
      setPostsFilterParam(subParam.filter);
    } else {
      setPostsFilterParam('all');
    }
    setCurrentView(view);
    setIsWebsiteMode(false);
    navigateTo('/admin/' + view);
    updatePageSeo({ title: `Admin Panel - ${view}` });
  };

  const handleOpenEditor = (post: Post) => {
    setEditorExpressDefault(false);
    setEditingPost(post);
    setCurrentView('editor');
    setIsWebsiteMode(false);
    navigateTo('/admin/editor');
  };

  const handleOpenPreview = (post: Post) => {
    setPreviewArticle(post);
    setPreviewPage(null);
    setIsWebsiteMode(true);
    navigateTo(getPostPublicPath(post));
    applyPostSeoToHead(post);
  };

  const handleLoginSuccess = () => {
    setIsAdminAuthenticated(true);
    setIsLoginModalOpen(false);
    setIsWebsiteMode(false);
    setCurrentView('dashboard');
    navigateTo('/admin/dashboard');
    updatePageSeo({ title: 'Admin Panel - Dashboard' });
  };

  const handleLogoutAdmin = async () => {
    await authService.logout();
    setIsAdminAuthenticated(false);
    setIsWebsiteMode(true);
    navigateTo('/');
    applyHomeSeoToHead();
    toast.success('Logged out successfully. Returned to public news portal.');
  };

  const handleBackToAdmin = () => {
    if (authService.isAuthenticated()) {
      setIsWebsiteMode(false);
      setPreviewArticle(null);
      setPreviewPage(null);
      navigateTo('/admin/dashboard');
      updatePageSeo({ title: 'Admin Panel - Dashboard' });
    } else {
      setIsLoginModalOpen(true);
    }
  };

  // If user is in public website mode (DEFAULT for all visitors)
  if (isWebsiteMode) {
    const activePublicRoute = parseCurrentRoute();
    if (activePublicRoute.type === 'portfolio') {
      return (
        <>
          <ToastContainer />
          <PortfolioShowcaseView
            secretSlug={activePublicRoute.secretSlug}
            initialTemplate={activePublicRoute.demoTemplate}
          />
        </>
      );
    }

    return (
      <>
        <ToastContainer />
        <PublicWebsiteView
          onBackToAdmin={handleBackToAdmin}
          onOpenAdminLogin={() => setIsLoginModalOpen(true)}
          isAdminAuthenticated={isAdminAuthenticated}
          onLogoutAdmin={handleLogoutAdmin}
          onOpenAdminAffiliate={() => handleNavigate('affiliate')}
          initialPost={previewArticle}
          initialPage={previewPage}
        />
        <AdminLoginModal
          isOpen={isLoginModalOpen}
          onClose={() => setIsLoginModalOpen(false)}
          onLoginSuccess={handleLoginSuccess}
        />
      </>
    );
  }

  return (
    <div className={`min-h-screen bg-[#F8FAFC] flex ${darkMode ? 'dark bg-slate-900 text-slate-100' : ''}`}>
      <ToastContainer />
      {/* Sidebar Navigation */}
      <Sidebar
        currentView={currentView}
        onNavigate={handleNavigate}
        isOpen={sidebarOpen}
        onCloseMobile={() => setSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        <FirebaseQuotaBanner />
        {/* Top Header */}
        <Header
          onToggleSidebar={() => setSidebarOpen(!sidebarOpen)}
          onViewWebsite={() => {
            setPreviewArticle(null);
            setPreviewPage(null);
            setIsWebsiteMode(true);
            navigateTo('/');
            applyHomeSeoToHead();
          }}
          onNavigate={handleNavigate}
          onLogout={handleLogoutAdmin}
          currentLanguage={currentLanguage}
          onLanguageChange={(lang) => setCurrentLanguage(lang)}
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode(!darkMode)}
        />

        {/* Cloud Sync Warning if localStorage session exists without active Firebase Google Auth or pending unsynced items */}
        {firebaseAuthChecked && (!isFirebaseConnected || pendingSyncCount > 0) && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 md:px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
            <p className="font-semibold">
              {!isFirebaseConnected ? (
                <>
                  ⚠️ আপনার Google ক্লাউড সেশন বিচ্ছিন্ন আছে
                  {pendingSyncCount > 0 ? ` (${pendingSyncCount}টি আইটেম এখনো ক্লাউডে যায়নি)` : ''} — লাইভ ওয়েবসাইটে (<span className="font-mono">official1.online</span>) সেভ করতে আগে Google দিয়ে Sign In করুন।
                </>
              ) : (
                <>
                  ⚠️ {pendingSyncCount}টি আইটেম এখনো ক্লাউডে সেভ হওয়ার অপেক্ষায় আছে — লাইভ ওয়েবসাইটে পাঠাতে Sync চাপুন।
                </>
              )}
            </p>
            {!isFirebaseConnected ? (
              <button
                type="button"
                onClick={() => setIsLoginModalOpen(true)}
                className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold rounded-lg shadow-2xs shrink-0 cursor-pointer"
              >
                Sign in with Google
              </button>
            ) : (
              <button
                type="button"
                disabled={isSyncingPending}
                onClick={async () => {
                  setIsSyncingPending(true);
                  try {
                    const res = await db.syncPendingItemsToCloud();
                    setPendingSyncCount(db.getPendingSyncCount());
                    if (res.synced > 0) {
                      toast.success(`✅ ${res.synced}টি আইটেম সফলভাবে ক্লাউডে সেভ হয়েছে!`);
                    }
                    if (res.failed > 0) {
                      toast.error(`${res.failed}টি আইটেম সেভ হতে পারেনি—দয়া করে আবার চেষ্টা করুন।`);
                    }
                  } finally {
                    setIsSyncingPending(false);
                  }
                }}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold rounded-lg shadow-2xs shrink-0 cursor-pointer"
              >
                {isSyncingPending ? 'Syncing...' : `Sync to Cloud (${pendingSyncCount})`}
              </button>
            )}
          </div>
        )}

        <AdminLoginModal
          isOpen={isLoginModalOpen}
          onClose={() => setIsLoginModalOpen(false)}
          onLoginSuccess={() => {
            handleLoginSuccess();
            setIsFirebaseConnected(isFirebaseAdminUser());
          }}
        />

        {/* Content Body */}
        <main className="flex-1 p-4 md:p-6 lg:p-8 max-w-[1600px] w-full mx-auto">
          {currentView === 'dashboard' && (
            <DashboardView
              onNavigate={handleNavigate}
              onOpenArticle={handleOpenPreview}
            />
          )}

          {currentView === 'posts' && (
            <PostsView
              onNavigate={handleNavigate}
              onEditPost={handleOpenEditor}
              onOpenPreview={handleOpenPreview}
              initialFilter={postsFilterParam}
            />
          )}

          {currentView === 'editor' && (
            <AdvancedEditorView
              postToEdit={editingPost}
              defaultExpressMode={editorExpressDefault}
              onBack={() => setCurrentView('posts')}
              onSaved={(savedPost) => {
                setEditingPost(savedPost);
                setCurrentView('posts');
              }}
            />
          )}

          {currentView === 'ai-assistant' && (
            <AiNewsAssistantView onNavigateToEditor={handleOpenEditor} />
          )}

          {currentView === 'breaking-news' && <BreakingTrendingView />}

          {currentView === 'ads' && <AdPlacementsView />}

          {currentView === 'affiliate' && (
            <AffiliateManagerView
              onOpenPublicStore={() => {
                setPreviewArticle(null);
                setPreviewPage(null);
                setIsWebsiteMode(true);
                navigateTo('/affiliated-produts');
              }}
            />
          )}

          {currentView === 'portfolio' && (
            <DemoPortfolioManagerView
              onOpenPublicPortfolio={(slug) => {
                setPreviewArticle(null);
                setPreviewPage(null);
                setIsWebsiteMode(true);
                navigateTo(`/p/${encodeURIComponent(slug)}`);
              }}
            />
          )}

          {currentView === 'media' && <MediaLibraryView />}

          {currentView === 'categories' && <CategoriesView />}

          {currentView === 'tags' && <CategoriesView />}

          {currentView === 'pages' && (
            <PagesView
              onOpenPublicPage={(page) => {
                setPreviewPage(page);
                setPreviewArticle(null);
                setIsWebsiteMode(true);
                navigateTo('/page/' + page.slug);
                updatePageSeo({
                  title: page.seoTitle || page.title,
                  description: page.seoDescription || page.title,
                });
              }}
            />
          )}

          {currentView === 'users' && <UsersView />}

          {currentView === 'comments' && <CommentsView />}

          {currentView === 'seo' && <SeoManagerView onEditPost={handleOpenEditor} />}

          {currentView === 'analytics' && <AnalyticsView />}

          {currentView === 'newsletter' && <NewsletterView />}

          {currentView === 'rss' && (
            <AdvancedToolsView onNavigateToEditor={handleOpenEditor} defaultTab="rss" />
          )}

          {currentView === 'calendar' && (
            <AdvancedToolsView onNavigateToEditor={handleOpenEditor} defaultTab="calendar" />
          )}

          {currentView === 'appearance' && <AppearanceView />}

          {currentView === 'security' && <SecurityBackupView />}

          {currentView === 'settings' && <SettingsView />}
        </main>
      </div>
    </div>
  );
}
