import {
  collection,
  doc,
  getDoc,
  getDocs,
  getCountFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  startAfter,
  documentId,
  limit,
  writeBatch,
  increment,
  Unsubscribe,
} from 'firebase/firestore';
import {
  firestoreDb,
  firebaseConfig,
  auth,
  onAuthStateChanged,
  handleFirestoreError,
  OperationType,
  waitForAuthReady,
} from './firebase';
import {
  Post,
  Category,
  Tag,
  MediaItem,
  User,
  AdPlacement,
  Page,
  Comment,
  NewsletterSubscriber,
  NewsletterCampaign,
  SystemSettings,
  ActivityLog,
  FooterConfig,
  AffiliateProduct,
} from '../types';

const ADMIN_EMAILS = ['alifsheenshopping@gmail.com', 'banicne7@gmail.com'];

export function isFirebaseAdminUser(): boolean {
  const user = auth.currentUser;
  if (!user || !user.email || !user.emailVerified) return false;
  return ADMIN_EMAILS.includes(user.email.toLowerCase());
}

// Strip undefined recursively so Firestore never throws on undefined fields
function cleanUndefined<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => cleanUndefined(item)) as unknown as T;
  }
  if (obj !== null && typeof obj === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = cleanUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

function safeId(id: string): string {
  const cleaned = String(id || `id-${Date.now()}`).replace(/[^a-zA-Z0-9_\-]/g, '-');
  return cleaned.slice(0, 128) || `id-${Date.now()}`;
}

function trunc(val: any, max: number): string {
  return String(val ?? '').slice(0, max);
}

function toFirestoreValue(val: any): Record<string, any> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    return { mapValue: { fields: toFirestoreFields(val) } };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== undefined) {
      fields[k] = toFirestoreValue(v);
    }
  }
  return fields;
}

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const err: any = new Error(timeoutMessage);
      err.code = 'deadline-exceeded';
      reject(err);
    }, ms);
    promise.then(
      (res) => {
        clearTimeout(timer);
        resolve(res);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// -------------------------------------------------------------
// Strict Payload Sanitizers matching firestore.rules allowlists
// -------------------------------------------------------------
export function sanitizePost(p: Post): Record<string, any> {
  const rawCats = [
    ...(Array.isArray(p.categories) ? p.categories : []),
    ...(p.category ? [p.category] : []),
  ]
    .map((c) => trunc(c, 100).trim())
    .filter(Boolean);
  const dedupedCats: string[] = [];
  const seenCats = new Set<string>();
  for (const c of rawCats) {
    const key = c.toLowerCase();
    if (!seenCats.has(key)) {
      seenCats.add(key);
      dedupedCats.push(c);
    }
    if (dedupedCats.length >= 10) break;
  }
  const primaryCategory = dedupedCats[0] || trunc(p.category || 'General', 100);
  const normalizedCategories = dedupedCats.length > 0 ? dedupedCats : [primaryCategory];

  const allowed: Record<string, any> = {
    id: safeId(p.id),
    title: trunc(p.title || 'Untitled', 300),
    subtitle: trunc(p.subtitle || '', 500),
    slug: trunc(p.slug || safeId(p.id), 300),
    content: trunc(p.content || '', 199000),
    blocks: Array.isArray(p.blocks) ? p.blocks.slice(0, 100) : [],
    excerpt: trunc(p.excerpt || p.title || '', 1000),
    category: primaryCategory,
    categories: normalizedCategories,
    tags: Array.isArray(p.tags) ? p.tags.slice(0, 25).map((t) => trunc(t, 60)) : [],
    authorId: trunc(p.author?.id || (p as any).authorId || 'u-1', 128),
    authorName: trunc(p.author?.name || (p as any).authorName || 'Editorial Desk', 120),
    authorAvatar: trunc(p.author?.avatar || (p as any).authorAvatar || '', 1000),
    status: ['published', 'draft', 'scheduled', 'pending_review', 'trash'].includes(p.status) ? p.status : 'draft',
    featuredImage:
      String(p.featuredImage || '').startsWith('data:image/') && String(p.featuredImage || '').length > 2000
        ? ''
        : trunc(p.featuredImage || '', 2000),
    imageCaption: trunc((p as any).imageCaption || '', 500),
    seo: p.seo ? cleanUndefined(p.seo) : { title: trunc(p.title, 200), description: '', focusKeyword: '', score: 0 },
    targetCountry: ['usa', 'uk', 'canada', 'australia', 'global'].includes(String(p.targetCountry || ''))
      ? (p.targetCountry as any)
      : 'usa',
    isBreaking: !!p.isBreaking,
    isTrending: !!p.isTrending,
    isHomepageSlider: !!p.isHomepageSlider,
    isEditorPick: !!p.isEditorPick,
    isAiGenerated: !!p.isAiGenerated,
    views: Math.max(0, Number(p.views) || 0),
    commentsCount: Math.max(0, Number(p.commentsCount) || 0),
    readTimeMinutes: Math.max(1, Number((p as any).readTimeMinutes) || 3),
    createdAt: trunc((p as any).createdAt || p.publishedAt || new Date().toISOString(), 64),
    updatedAt: trunc(p.updatedAt || new Date().toISOString(), 64),
  };
  if (p.scheduledAt) allowed.scheduledAt = trunc(p.scheduledAt, 64);
  if (p.aiApprovalStatus && ['pending', 'approved', 'rejected'].includes(p.aiApprovalStatus)) {
    allowed.aiApprovalStatus = p.aiApprovalStatus;
  }
  if (p.editorialNotes) allowed.editorialNotes = trunc(p.editorialNotes, 2000);
  if (p.publishedAt) allowed.publishedAt = trunc(p.publishedAt, 64);
  return cleanUndefined(allowed);
}

export function sanitizeCategory(c: Category): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(c.id),
    name: trunc(c.name || 'Category', 100),
    slug: trunc(c.slug || safeId(c.id), 120),
    color: trunc(c.color || '#0284C7', 32),
    description: trunc(c.description || '', 500),
    count: Math.max(0, Number(c.count) || 0),
  };
  if (c.image) allowed.image = trunc(c.image, 2000);
  if (c.metaTitle) allowed.metaTitle = trunc(c.metaTitle, 200);
  if (c.metaDescription) allowed.metaDescription = trunc(c.metaDescription, 500);
  return cleanUndefined(allowed);
}

export function sanitizeTag(t: Tag): Record<string, any> {
  return cleanUndefined({
    id: safeId(t.id),
    name: trunc(t.name || 'Tag', 100),
    slug: trunc(t.slug || safeId(t.id), 120),
    count: Math.max(0, Number(t.count) || 0),
  });
}

export function sanitizePage(p: Page): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(p.id),
    title: trunc(p.title || 'Page', 200),
    slug: trunc(p.slug || safeId(p.id), 200),
    template: ['default', 'about', 'contact', 'privacy', 'terms'].includes(p.template) ? p.template : 'default',
    status: p.status === 'draft' ? 'draft' : 'published',
    content: trunc(p.content || '', 99000),
    updatedAt: trunc(p.updatedAt || new Date().toISOString().slice(0, 10), 64),
    showInMenu: !!p.showInMenu,
    showInFooter: p.showInFooter !== undefined ? !!p.showInFooter : true,
  };
  if (p.menuOrder !== undefined) allowed.menuOrder = Number(p.menuOrder) || 0;
  if (p.seoTitle) allowed.seoTitle = trunc(p.seoTitle, 200);
  if (p.seoDescription) allowed.seoDescription = trunc(p.seoDescription, 500);
  return cleanUndefined(allowed);
}

export function sanitizeAd(a: AdPlacement): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(a.id),
    name: trunc(a.name || 'Ad Slot', 150),
    key: trunc(a.key || safeId(a.id), 100),
    type: ['Code', 'Image', 'AdSense'].includes(a.type) ? a.type : 'Code',
    size: trunc(a.size || 'Responsive', 64),
    status: a.status === 'Active' ? 'Active' : 'Inactive',
    impressions: Math.max(0, Number(a.impressions) || 0),
    clicks: Math.max(0, Number(a.clicks) || 0),
    deviceTarget: ['all', 'desktop', 'mobile'].includes(a.deviceTarget) ? a.deviceTarget : 'all',
  };
  if (a.customCode) allowed.customCode = trunc(a.customCode, 20000);
  if (a.imageUrl) allowed.imageUrl = trunc(a.imageUrl, 2000);
  if (a.targetUrl) allowed.targetUrl = trunc(a.targetUrl, 2000);
  if (a.priority !== undefined) allowed.priority = Number(a.priority) || 0;
  return cleanUndefined(allowed);
}

export function sanitizeMedia(m: MediaItem): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(m.id),
    name: trunc(m.name || 'media', 200),
    url: trunc(m.url || '', 450000),
    type: m.type === 'video' ? 'video' : 'image',
    size: trunc(m.size || '0 KB', 64),
    dimensions: trunc(m.dimensions || '', 64),
    format: trunc(m.format || 'image/jpeg', 64),
    altText: trunc(m.altText || '', 500),
    uploadedAt: trunc(m.uploadedAt || new Date().toISOString().slice(0, 10), 64),
  };
  if (m.caption) allowed.caption = trunc(m.caption, 500);
  return cleanUndefined(allowed);
}

// Note: Strip authorEmail PII before storing in public /comments collection
export function sanitizeComment(c: Comment): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(c.id),
    postId: trunc(c.postId || '', 128),
    postTitle: trunc(c.postTitle || '', 300),
    authorName: trunc(c.authorName || 'Reader', 120),
    authorAvatar: trunc(c.authorAvatar || '', 1000),
    content: trunc(c.content || '', 3000),
    status: ['approved', 'pending', 'spam', 'trash'].includes(c.status) ? c.status : 'pending',
    createdAt: trunc(c.createdAt || 'Just now', 64),
  };
  if (Array.isArray(c.replies)) allowed.replies = c.replies.slice(0, 20);
  return cleanUndefined(allowed);
}

export function sanitizeUser(u: User): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(u.id),
    name: trunc(u.name || 'User', 120),
    email: trunc(u.email || '', 200),
    avatar: trunc(u.avatar || '', 2000),
    role: ['Administrator', 'Editor', 'Author', 'Contributor'].includes(u.role) ? u.role : 'Contributor',
    status: u.status === 'suspended' ? 'suspended' : 'active',
    twoFactorEnabled: !!u.twoFactorEnabled,
    articlesCount: Math.max(0, Number(u.articlesCount) || 0),
  };
  if (u.bio) allowed.bio = trunc(u.bio, 1000);
  if (u.lastLogin) allowed.lastLogin = trunc(u.lastLogin, 100);
  if (Array.isArray(u.loginHistory)) allowed.loginHistory = u.loginHistory.slice(0, 10);
  if (Array.isArray(u.activityLogs)) allowed.activityLogs = u.activityLogs.slice(0, 20);
  return cleanUndefined(allowed);
}

export function sanitizePublicSettings(s: SystemSettings): Record<string, any> {
  const payload: Record<string, any> = {
    id: 'site_settings',
    siteName: trunc(s.siteName, 150),
    tagline: trunc(s.tagline, 300),
    siteUrl: trunc(s.siteUrl, 300),
    language: trunc(s.language, 64),
    timezone: trunc(s.timezone, 100),
    permalinkStructure: trunc(s.permalinkStructure, 150),
    logoUrl: trunc(s.logoUrl, 2000),
    faviconUrl: trunc(s.faviconUrl, 2000),
    primaryColor: trunc(s.primaryColor, 32),
    darkMode: !!s.darkMode,
    googleAnalyticsId: trunc(s.googleAnalyticsId, 100),
    searchConsoleCode: trunc(s.searchConsoleCode, 300),
    adsenseClientId: trunc(s.adsenseClientId, 100),
    autoAds: !!s.autoAds,
    breakingNewsTickerActive: !!s.breakingNewsTickerActive,
    breakingNewsText: trunc(s.breakingNewsText, 1000),
    robotsTxt: trunc(s.robotsTxt || '', 5000),
    amazonAffiliateTag: trunc(s.amazonAffiliateTag || '', 64),
    amazonOneLinkScript: trunc(s.amazonOneLinkScript || '', 4000),
  };
  if (s.rankSeo && typeof s.rankSeo === 'object') {
    payload.rankSeo = cleanUndefined(s.rankSeo);
  }
  if (Array.isArray(s.seoRedirects)) {
    payload.seoRedirects = s.seoRedirects.slice(0, 100).map((r) =>
      cleanUndefined({
        id: safeId(r.id),
        sourcePath: trunc(r.sourcePath || '/', 300),
        targetUrl: trunc(r.targetUrl || '/', 500),
        type: ['301', '302', '410'].includes(r.type) ? r.type : '301',
        active: !!r.active,
        hits: Math.max(0, Number(r.hits) || 0),
        note: trunc(r.note || '', 200),
        createdAt: trunc(r.createdAt || new Date().toISOString().slice(0, 10), 64),
      })
    );
  }
  return cleanUndefined(payload);
}

export function sanitizeAdminSettings(s: SystemSettings): Record<string, any> {
  const allowed: Record<string, any> = {
    id: 'system',
    smtpHost: trunc(s.smtpHost, 200),
    smtpPort: trunc(s.smtpPort, 20),
    smtpUser: trunc(s.smtpUser, 200),
    smtpSecure: !!s.smtpSecure,
    robotsTxt: trunc(s.robotsTxt, 5000),
    sitemapAutoPing: !!s.sitemapAutoPing,
    backupDaily: !!s.backupDaily,
    backupTime: trunc(s.backupTime, 64),
    ipBlacklist: Array.isArray(s.ipBlacklist) ? s.ipBlacklist.slice(0, 50) : [],
    ipWhitelist: Array.isArray(s.ipWhitelist) ? s.ipWhitelist.slice(0, 50) : [],
    maxLoginAttempts: Math.max(1, Number(s.maxLoginAttempts) || 5),
  };
  if (s.lastBackupAt) allowed.lastBackupAt = trunc(s.lastBackupAt, 100);
  return cleanUndefined(allowed);
}

export function sanitizeFooterConfig(f: FooterConfig): Record<string, any> {
  return cleanUndefined({
    id: 'footer_config',
    aboutText: trunc(f.aboutText, 2000),
    publisherText: trunc(f.publisherText, 300),
    copyrightText: trunc(f.copyrightText, 300),
    columns: Array.isArray(f.columns) ? f.columns.slice(0, 10) : [],
  });
}

export function sanitizeSubscriber(s: NewsletterSubscriber): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(s.id),
    email: trunc(s.email, 200),
    status: s.status === 'unsubscribed' ? 'unsubscribed' : 'active',
    subscribedAt: trunc(s.subscribedAt || new Date().toISOString().slice(0, 10), 64),
    tags: Array.isArray(s.tags) ? s.tags.slice(0, 10).map((t) => trunc(t, 60)) : [],
  };
  if (s.name) allowed.name = trunc(s.name, 120);
  return cleanUndefined(allowed);
}

export function sanitizeCampaign(c: NewsletterCampaign): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(c.id),
    subject: trunc(c.subject, 300),
    template: trunc(c.template, 200),
    status: ['draft', 'scheduled', 'sent'].includes(c.status) ? c.status : 'draft',
    recipientsCount: Math.max(0, Number(c.recipientsCount) || 0),
  };
  if (c.sentAt) allowed.sentAt = trunc(c.sentAt, 64);
  if (c.openRate) allowed.openRate = trunc(c.openRate, 32);
  if (c.clickRate) allowed.clickRate = trunc(c.clickRate, 32);
  return cleanUndefined(allowed);
}

export function sanitizeLog(l: ActivityLog): Record<string, any> {
  return cleanUndefined({
    id: safeId(l.id),
    userId: trunc(l.userId || 'u-1', 128),
    userName: trunc(l.userName || 'System', 120),
    action: trunc(l.action || 'Action', 200),
    details: trunc(l.details || '', 1000),
    ip: trunc(l.ip || '', 64),
    timestamp: trunc(l.timestamp || new Date().toISOString(), 64),
    level: ['info', 'warning', 'security', 'success'].includes(l.level) ? l.level : 'info',
  });
}

export function sanitizeAffiliateProduct(p: AffiliateProduct): Record<string, any> {
  const allowed: Record<string, any> = {
    id: safeId(p.id),
    title: trunc(p.title || 'Amazon Product', 240),
    description: trunc(p.description || '', 2000),
    amazonUrl: trunc(p.amazonUrl || 'https://www.amazon.com', 2000),
    imageUrl: trunc(p.imageUrl || '', 450000),
    category: trunc(p.category || 'Recommended Gear', 100),
    brand: trunc(p.brand || '', 100),
    price: trunc(p.price || '', 40),
    originalPrice: trunc(p.originalPrice || '', 40),
    badgeText: trunc(p.badgeText || '', 60),
    asin: trunc(p.asin || '', 32),
    rating:
      p.rating !== undefined && Number.isFinite(Number(p.rating))
        ? Math.min(5, Math.max(0, Math.round(Number(p.rating) * 10) / 10))
        : undefined,
    reviewCount:
      p.reviewCount !== undefined && Number.isFinite(Number(p.reviewCount))
        ? Math.min(10000000, Math.max(0, Math.round(Number(p.reviewCount))))
        : undefined,
    isFeatured: !!p.isFeatured,
    status: p.status === 'draft' ? 'draft' : 'published',
    clicks: Math.max(0, Number(p.clicks) || 0),
    sortOrder: Number(p.sortOrder) || 0,
    createdAt: trunc(p.createdAt || new Date().toISOString(), 64),
    updatedAt: trunc(p.updatedAt || new Date().toISOString(), 64),
  };
  return cleanUndefined(allowed);
}

// -------------------------------------------------------------
// Real-Time Sync Callbacks
// -------------------------------------------------------------
export interface SyncCallbacks {
  onPostsUpdate: (
    posts: Post[],
    firestoreInitialized: boolean,
    meta?: { hasMore?: boolean; nextCursor?: string | null; append?: boolean }
  ) => void;
  onCategoriesUpdate: (categories: Category[], firestoreInitialized: boolean) => void;
  onTagsUpdate: (tags: Tag[], firestoreInitialized: boolean) => void;
  onPagesUpdate: (pages: Page[], firestoreInitialized: boolean) => void;
  onAdsUpdate: (ads: AdPlacement[], firestoreInitialized: boolean) => void;
  onMediaUpdate: (media: MediaItem[], firestoreInitialized: boolean) => void;
  onCommentsUpdate: (comments: Comment[], firestoreInitialized: boolean) => void;
  onAffiliateProductsUpdate: (products: AffiliateProduct[], firestoreInitialized: boolean) => void;
  onPublicSettingsUpdate: (settings: Partial<SystemSettings>) => void;
  onFooterConfigUpdate: (footer: FooterConfig) => void;
  onAdminSettingsUpdate: (settings: Partial<SystemSettings>) => void;
  onUsersUpdate: (users: User[]) => void;
  onSubscribersUpdate: (subscribers: NewsletterSubscriber[]) => void;
  onCampaignsUpdate: (campaigns: NewsletterCampaign[]) => void;
  onLogsUpdate: (logs: ActivityLog[]) => void;
  getSeedState: () => {
    posts: Post[];
    categories: Category[];
    tags: Tag[];
    pages: Page[];
    ads: AdPlacement[];
    media: MediaItem[];
    comments: Comment[];
    users: User[];
    settings: SystemSettings;
    footerConfig: FooterConfig;
    subscribers: NewsletterSubscriber[];
    campaigns: NewsletterCampaign[];
    logs: ActivityLog[];
  };
}

class FirestoreSyncService {
  private unsubscribers: Unsubscribe[] = [];
  private adminUnsubscribers: Unsubscribe[] = [];
  private callbacks: SyncCallbacks | null = null;
  private isRemoteConfigInitialized = false;
  private isSeeding = false;
  private lastAttachedAdminState: boolean | null = null;

  public start(callbacks: SyncCallbacks) {
    if (typeof window === 'undefined') return;
    this.callbacks = callbacks;

    const applyListenersForUser = async (user: any) => {
      const adminActive =
        !!user &&
        !!user.email &&
        !!user.emailVerified &&
        ADMIN_EMAILS.includes(user.email.toLowerCase());

      if (this.lastAttachedAdminState === adminActive) {
        return;
      }
      this.lastAttachedAdminState = adminActive;

      this.detachAll();
      this.attachPublicListeners(adminActive);

      if (adminActive) {
        await this.ensureAdminDocument(user.uid, user.email!);
        await this.seedFirestoreIfEmpty();
        this.attachAdminListeners();
      }
    };

    waitForAuthReady(1200)
      .then((user) => applyListenersForUser(user))
      .catch(() => applyListenersForUser(auth.currentUser));

    // Watch Firebase Auth state to switch between public & full admin listeners
    onAuthStateChanged(auth, async (user) => {
      await applyListenersForUser(user);
    });
  }

  private detachAll() {
    this.unsubscribers.forEach((u) => u());
    this.unsubscribers = [];
    this.adminUnsubscribers.forEach((u) => u());
    this.adminUnsubscribers = [];
  }

  private async ensureAdminDocument(uid: string, email: string) {
    try {
      const adminRef = doc(firestoreDb, 'admins', safeId(uid));
      const snap = await getDoc(adminRef);
      if (!snap.exists()) {
        await setDoc(adminRef, {
          uid: safeId(uid),
          email: email.toLowerCase(),
          role: 'Administrator',
          updatedAt: new Date().toISOString(),
        });
      }
    } catch (e) {
      // Bootstrapped email rules still authorize the admin even if admins doc write fails
      console.warn('Admin doc check skipped:', e);
    }
  }

  private async seedFirestoreIfEmpty() {
    if (this.isSeeding || !this.callbacks) return;
    this.isSeeding = true;
    try {
      const settingsSnap = await getDoc(doc(firestoreDb, 'config', 'site_settings'));
      if (settingsSnap.exists()) {
        this.isRemoteConfigInitialized = true;
        return;
      }

      const seed = this.callbacks.getSeedState();
      const batch = writeBatch(firestoreDb);

      batch.set(doc(firestoreDb, 'config', 'site_settings'), sanitizePublicSettings(seed.settings));
      batch.set(doc(firestoreDb, 'config', 'footer_config'), sanitizeFooterConfig(seed.footerConfig));
      batch.set(doc(firestoreDb, 'admin_config', 'system'), sanitizeAdminSettings(seed.settings));

      seed.posts.forEach((p) => batch.set(doc(firestoreDb, 'posts', safeId(p.id)), sanitizePost(p)));
      seed.categories.forEach((c) => batch.set(doc(firestoreDb, 'categories', safeId(c.id)), sanitizeCategory(c)));
      seed.tags.forEach((t) => batch.set(doc(firestoreDb, 'tags', safeId(t.id)), sanitizeTag(t)));
      seed.pages.forEach((pg) => batch.set(doc(firestoreDb, 'pages', safeId(pg.id)), sanitizePage(pg)));
      seed.ads.forEach((ad) => batch.set(doc(firestoreDb, 'ads', safeId(ad.id)), sanitizeAd(ad)));
      seed.media.forEach((m) => batch.set(doc(firestoreDb, 'media', safeId(m.id)), sanitizeMedia(m)));
      seed.comments.forEach((cm) => batch.set(doc(firestoreDb, 'comments', safeId(cm.id)), sanitizeComment(cm)));
      seed.users.forEach((u) => batch.set(doc(firestoreDb, 'users', safeId(u.id)), sanitizeUser(u)));
      seed.subscribers.forEach((sub) => batch.set(doc(firestoreDb, 'subscribers', safeId(sub.id)), sanitizeSubscriber(sub)));
      seed.campaigns.forEach((camp) => batch.set(doc(firestoreDb, 'campaigns', safeId(camp.id)), sanitizeCampaign(camp)));
      seed.logs.slice(0, 20).forEach((l) => batch.set(doc(firestoreDb, 'logs', safeId(l.id)), sanitizeLog(l)));

      await batch.commit();
      this.isRemoteConfigInitialized = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'seed_initial_cms');
    } finally {
      this.isSeeding = false;
    }
  }

  private static readonly PUBLIC_SYNC_TS_KEY = 'alif_pub_fb_sync_ts';
  private static readonly QUOTA_BACKOFF_KEY = 'alif_fb_quota_backoff_until';
  private static readonly PUBLIC_SYNC_INTERVAL_MS = 10 * 60 * 1000;
  private static readonly QUOTA_BACKOFF_MS = 10 * 60 * 1000;

  private isQuotaBackoffActive(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      const raw = Number(window.localStorage.getItem(FirestoreSyncService.QUOTA_BACKOFF_KEY) || 0);
      return Number.isFinite(raw) && Date.now() < raw;
    } catch {
      return false;
    }
  }

  private recordQuotaBackoffIfNeeded(error: unknown): void {
    const rawMsg = error instanceof Error ? error.message : String(error || '');
    const rawCode = String((error as any)?.code || '').toLowerCase();
    if (rawCode.includes('resource-exhausted') || /quota|resource_exhausted|429/i.test(rawMsg)) {
      try {
        window.localStorage.setItem(
          FirestoreSyncService.QUOTA_BACKOFF_KEY,
          String(Date.now() + FirestoreSyncService.QUOTA_BACKOFF_MS)
        );
      } catch {
        // Ignore storage error
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app:firebase-quota-exceeded'));
      }
    }
  }

  private isFlushingSupabase = false;
  private adminPostsIndexMissing = false;
  private publicPostsIndexMissing = false;

  private clearQuotaBackoff(): void {
    if (typeof window === 'undefined') return;
    try {
      if (window.localStorage.getItem(FirestoreSyncService.QUOTA_BACKOFF_KEY)) {
        window.localStorage.removeItem(FirestoreSyncService.QUOTA_BACKOFF_KEY);
        window.dispatchEvent(new CustomEvent('app:firebase-quota-cleared'));
      }
    } catch {
      // Ignore storage error
    }
    if (isFirebaseAdminUser()) {
      void this.flushPendingSupabaseToFirebase();
    }
  }

  private async mirrorMutationToSupabase(
    action: 'upsert' | 'delete',
    collectionName: string,
    docId: string,
    data: Record<string, any> | undefined,
    pendingFirebaseSync: boolean
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !auth.currentUser) return false;
    try {
      const token = await auth.currentUser.getIdToken();
      if (!token) return false;
      const res = await fetch('/api/supabase-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          action,
          collection: collectionName,
          docId,
          data: action === 'upsert' ? data : undefined,
          pendingFirebaseSync,
        }),
      });
      if (!res.ok) return false;
      const json: any = await res.json().catch(() => null);
      const ok = Boolean(json?.ok);
      if (ok && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app:supabase-sync-updated'));
      }
      return ok;
    } catch {
      return false;
    }
  }

  public async flushPendingSupabaseToFirebase(): Promise<number> {
    if (typeof window === 'undefined' || this.isFlushingSupabase) return 0;
    if (!isFirebaseAdminUser() || this.isQuotaBackoffActive()) return 0;
    this.isFlushingSupabase = true;
    let syncedCount = 0;

    try {
      const user = auth.currentUser;
      if (!user) return 0;
      const token = await user.getIdToken();
      if (!token) return 0;

      const res = await fetch('/api/supabase-sync?action=pending', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (!res.ok) return 0;
      const json: any = await res.json().catch(() => null);
      if (!json?.ok || !Array.isArray(json.items) || json.items.length === 0) return 0;

      const syncedItems: Array<{ collection: string; docId: string }> = [];

      for (const item of json.items) {
        if (this.isQuotaBackoffActive()) break;
        const col = String(item.collection || '').trim();
        const id = safeId(String(item.docId || ''));
        if (!col || !id) continue;

        try {
          if (item.isDeleted) {
            await withTimeout(deleteDoc(doc(firestoreDb, col, id)), 10000, 'Firebase sync delete timeout');
          } else {
            await withTimeout(
              setDoc(doc(firestoreDb, col, id), item.data || {}),
              10000,
              'Firebase sync write timeout'
            );
          }
          syncedItems.push({ collection: col, docId: id });
          syncedCount++;
        } catch (err: any) {
          this.recordQuotaBackoffIfNeeded(err);
          const msg = String(err?.message || '').toLowerCase();
          if (String(err?.code || '').includes('resource-exhausted') || msg.includes('quota')) {
            break;
          }
        }
      }

      if (syncedItems.length > 0) {
        await fetch('/api/supabase-sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'mark_synced', items: syncedItems }),
        }).catch(() => {});
        this.invalidatePublicCache();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('app:supabase-sync-updated'));
        }
      }
    } catch {
      // Non-fatal background sync-back
    } finally {
      this.isFlushingSupabase = false;
    }

    return syncedCount;
  }

  public invalidatePublicCache(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(FirestoreSyncService.PUBLIC_SYNC_TS_KEY);
    } catch {
      // Ignore storage error
    }
    const user = auth.currentUser;
    if (user) {
      user
        .getIdToken()
        .then((token) => {
          if (!token) return;
          return fetch('/api/cache-invalidate', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          });
        })
        .catch(() => {
          // Non-fatal cache invalidation
        });
    }
  }

  private encodePostCursor(cursor: { updatedAt: string; id: string }): string {
    try {
      return btoa(JSON.stringify(cursor));
    } catch {
      return '';
    }
  }

  private decodePostCursor(raw?: string | null): { updatedAt: string; id: string } | null {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
      const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
      const parsed = JSON.parse(atob(padded));
      if (parsed && typeof parsed.updatedAt === 'string' && typeof parsed.id === 'string') {
        return { updatedAt: parsed.updatedAt, id: parsed.id };
      }
    } catch {
      // Ignore malformed cursor
    }
    return null;
  }

  public async loadAdminPostsPage(options: {
    pageSize?: number;
    cursor?: { updatedAt: string; id: string } | null;
  } = {}): Promise<{
    posts: Post[];
    hasMore: boolean;
    lastCursor: { updatedAt: string; id: string } | null;
  }> {
    const safeSize = Math.min(10, Math.max(1, options.pageSize || 10));
    if (this.isQuotaBackoffActive()) {
      return { posts: [], hasMore: false, lastCursor: null };
    }

    try {
      const constraints: any[] = [
        orderBy('updatedAt', 'desc'),
        orderBy(documentId(), 'desc'),
      ];
      if (options.cursor) {
        constraints.push(startAfter(options.cursor.updatedAt, options.cursor.id));
      }
      constraints.push(limit(safeSize + 1));

      let snap;
      if (this.adminPostsIndexMissing && !options.cursor) {
        snap = await getDocs(query(collection(firestoreDb, 'posts'), limit(safeSize + 1)));
      } else {
        try {
          snap = await getDocs(query(collection(firestoreDb, 'posts'), ...constraints));
        } catch (err: any) {
          const msg = String(err?.message || '').toLowerCase();
          if (!options.cursor && (String(err?.code || '').includes('failed-precondition') || msg.includes('index'))) {
            this.adminPostsIndexMissing = true;
            snap = await getDocs(query(collection(firestoreDb, 'posts'), limit(safeSize + 1)));
          } else {
            throw err;
          }
        }
      }

      const docs = snap.docs;
      const hasMore = docs.length > safeSize;
      const slice = hasMore ? docs.slice(0, safeSize) : docs;
      const mapped = this.mapPostDocs(slice);
      const lastDoc = slice.length > 0 ? slice[slice.length - 1] : null;
      const lastCursor =
        lastDoc
          ? {
              updatedAt: String((lastDoc.data() as any)?.updatedAt || (lastDoc.data() as any)?.publishedAt || ''),
              id: lastDoc.id,
            }
          : null;

      return { posts: mapped, hasMore, lastCursor };
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      handleFirestoreError(error, OperationType.LIST, 'posts_paginated');
      return { posts: [], hasMore: false, lastCursor: null };
    }
  }

  public async getAdminPostsCount(): Promise<number | null> {
    if (this.isQuotaBackoffActive()) return null;
    try {
      const snap = await getCountFromServer(collection(firestoreDb, 'posts'));
      return snap.data().count;
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      return null;
    }
  }

  public async loadPublicPostsPage(options: {
    section?: 'latest' | 'trending' | 'breaking' | 'category' | 'related';
    category?: string;
    cursor?: string | null;
    limit?: number;
    excludeId?: string;
  }): Promise<{
    posts: Post[];
    nextCursor: string | null;
    hasMore: boolean;
  }> {
    const section = options.section || 'latest';
    const maxAllowed =
      section === 'breaking' ? 5 : section === 'trending' ? 6 : section === 'related' ? 6 : 10;
    const safeLimit = Math.min(maxAllowed, Math.max(1, options.limit || maxAllowed));

    const params = new URLSearchParams();
    params.set('section', section);
    params.set('limit', String(safeLimit));
    if (options.category) params.set('category', options.category);
    if (options.cursor) params.set('cursor', options.cursor);
    if (options.excludeId) params.set('excludeId', options.excludeId);

    try {
      const res = await fetch(`/api/posts?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (res.status === 429 || res.status === 503) {
        this.recordQuotaBackoffIfNeeded('429 quota resource_exhausted');
        return { posts: [], nextCursor: null, hasMore: false };
      }
      if (res.ok) {
        const json: any = await res.json();
        if (json?.stale || json?.quotaBlocked) {
          this.recordQuotaBackoffIfNeeded('429 quota resource_exhausted');
        }
        if (json?.ok && Array.isArray(json.posts)) {
          return {
            posts: json.posts as Post[],
            nextCursor: json.nextCursor || null,
            hasMore: Boolean(json.hasMore),
          };
        }
      }
      // Server responded (avoid hammering Firestore directly from browsers when API returns an error/empty state)
      return { posts: [], nextCursor: null, hasMore: false };
    } catch {
      // Fallback below only if /api/posts is unreachable in offline dev and backoff is inactive
    }

    if (this.isQuotaBackoffActive()) {
      return { posts: [], nextCursor: null, hasMore: false };
    }

    try {
      const constraints: any[] = [where('status', '==', 'published')];
      if (section === 'breaking') {
        constraints.push(where('isBreaking', '==', true));
      } else if (section === 'trending') {
        constraints.push(where('isTrending', '==', true));
      } else if ((section === 'category' || section === 'related') && options.category) {
        constraints.push(where('categories', 'array-contains', options.category));
      }
      const decoded = this.decodePostCursor(options.cursor);
      const orderedConstraints = [
        ...constraints,
        orderBy('updatedAt', 'desc'),
        orderBy(documentId(), 'desc'),
        ...(decoded ? [startAfter(decoded.updatedAt, decoded.id)] : []),
        limit(safeLimit + 1),
      ];

      let snap;
      if (this.publicPostsIndexMissing && !decoded) {
        snap = await getDocs(query(collection(firestoreDb, 'posts'), ...constraints, limit(safeLimit + 1)));
      } else {
        try {
          snap = await getDocs(query(collection(firestoreDb, 'posts'), ...orderedConstraints));
        } catch (err: any) {
          const msg = String(err?.message || '').toLowerCase();
          if (!decoded && (String(err?.code || '').includes('failed-precondition') || msg.includes('index'))) {
            this.publicPostsIndexMissing = true;
            snap = await getDocs(query(collection(firestoreDb, 'posts'), ...constraints, limit(safeLimit + 1)));
          } else {
            throw err;
          }
        }
      }

      const docs = snap.docs;
      const hasMore = docs.length > safeLimit;
      const slice = hasMore ? docs.slice(0, safeLimit) : docs;
      const mapped = this.mapPostDocs(slice).filter((p) => !options.excludeId || p.id !== options.excludeId);
      const lastDoc = slice.length > 0 ? slice[slice.length - 1] : null;
      const nextCursor =
        hasMore && lastDoc
          ? this.encodePostCursor({
              updatedAt: String((lastDoc.data() as any)?.updatedAt || (lastDoc.data() as any)?.publishedAt || ''),
              id: lastDoc.id,
            })
          : null;

      return { posts: mapped.slice(0, safeLimit), nextCursor, hasMore };
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      handleFirestoreError(error, OperationType.LIST, `posts_${section}`);
      return { posts: [], nextCursor: null, hasMore: false };
    }
  }

  private shouldRunPublicFetch(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.isQuotaBackoffActive()) return false;
    try {
      const last = Number(window.localStorage.getItem(FirestoreSyncService.PUBLIC_SYNC_TS_KEY) || 0);
      if (Number.isFinite(last) && Date.now() - last < FirestoreSyncService.PUBLIC_SYNC_INTERVAL_MS) {
        return false;
      }
    } catch {
      return true;
    }
    return true;
  }

  private markPublicFetchComplete(): void {
    try {
      window.localStorage.setItem(FirestoreSyncService.PUBLIC_SYNC_TS_KEY, String(Date.now()));
    } catch {
      // Ignore storage error
    }
  }

  private mapPostDocs(docs: any[]): Post[] {
    const list: Post[] = docs.map((d) => {
      const raw = d.data() as any;
      return {
        ...raw,
        id: raw.id || d.id,
        category: raw.category || (Array.isArray(raw.categories) && raw.categories[0]) || 'General',
        categories:
          Array.isArray(raw.categories) && raw.categories.length > 0
            ? raw.categories
            : [raw.category || 'General'],
        blocks: Array.isArray(raw.blocks) ? raw.blocks : [],
        tags: Array.isArray(raw.tags) ? raw.tags : [],
        author: raw.author || {
          id: raw.authorId || 'u-1',
          name: raw.authorName || 'Editorial Desk',
          avatar:
            raw.authorAvatar ||
            'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=100&auto=format&fit=crop&q=80',
          role: 'Administrator',
        },
        isFeatured: !!raw.isFeatured,
        sharesCount: Number(raw.sharesCount) || 0,
        aiApprovalStatus: raw.aiApprovalStatus || 'approved',
        targetCountry: raw.targetCountry || undefined,
        publishedAt: raw.publishedAt || raw.createdAt || raw.updatedAt || '',
      } as Post;
    });
    list.sort((a, b) => (b.updatedAt || b.publishedAt || '').localeCompare(a.updatedAt || a.publishedAt || ''));
    return list;
  }

  private mapAffiliateDocs(docs: any[]): AffiliateProduct[] {
    const products: AffiliateProduct[] = docs.map((d) => {
      const raw = d.data() as any;
      return {
        id: raw.id || d.id,
        title: raw.title || 'Amazon Product',
        description: raw.description || '',
        amazonUrl: raw.amazonUrl || '',
        imageUrl: raw.imageUrl || '',
        category: raw.category || 'Recommended Gear',
        brand: raw.brand || '',
        price: raw.price || '',
        originalPrice: raw.originalPrice || '',
        badgeText: raw.badgeText || '',
        asin: raw.asin || '',
        rating:
          raw.rating !== undefined && Number.isFinite(Number(raw.rating))
            ? Math.min(5, Math.max(0, Number(raw.rating)))
            : undefined,
        reviewCount:
          raw.reviewCount !== undefined && Number.isFinite(Number(raw.reviewCount))
            ? Math.max(0, Math.round(Number(raw.reviewCount)))
            : undefined,
        isFeatured: !!raw.isFeatured,
        status: raw.status === 'draft' ? 'draft' : 'published',
        clicks: Number(raw.clicks) || 0,
        sortOrder: Number(raw.sortOrder) || 0,
        createdAt: raw.createdAt || '',
        updatedAt: raw.updatedAt || '',
      };
    });
    products.sort((a, b) => {
      if (Boolean(b.isFeatured) !== Boolean(a.isFeatured)) {
        return b.isFeatured ? 1 : -1;
      }
      return (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '');
    });
    return products;
  }

  private async fetchPublicOnce(): Promise<void> {
    if (!this.callbacks) return;
    const cb = this.callbacks;

    // 1. Primary path: ALWAYS fetch fresh /api/public-feed on load/refresh (served from Supabase first — zero Firestore reads, no Clear Site Data needed)
    try {
      const res = await fetch('/api/public-feed', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (res.status === 429 || res.status === 503) {
        this.recordQuotaBackoffIfNeeded('429 quota resource_exhausted');
        return;
      }
      if (res.ok) {
        const feed: any = await res.json();
        if (feed && feed.ok !== false) {
          if (feed.stale || feed.quotaBlocked) {
            this.recordQuotaBackoffIfNeeded('429 quota resource_exhausted');
          } else if (feed.source !== 'supabase' && feed.source !== 'cache') {
            this.clearQuotaBackoff();
          }
          if (feed.settings && typeof feed.settings === 'object') {
            this.isRemoteConfigInitialized = true;
            cb.onPublicSettingsUpdate(feed.settings as Partial<SystemSettings>);
          }
          if (feed.footerConfig && typeof feed.footerConfig === 'object') {
            cb.onFooterConfigUpdate({
              aboutText: feed.footerConfig.aboutText || '',
              publisherText: feed.footerConfig.publisherText || '',
              copyrightText: feed.footerConfig.copyrightText || '',
              columns: Array.isArray(feed.footerConfig.columns) ? feed.footerConfig.columns : [],
            });
          }
          if (Array.isArray(feed.posts) && (feed.posts.length > 0 || this.isRemoteConfigInitialized)) {
            cb.onPostsUpdate(feed.posts as Post[], this.isRemoteConfigInitialized || feed.posts.length > 0, {
              hasMore: Boolean(feed.postsHasMore),
              nextCursor: feed.postsNextCursor || null,
            });
          }
          if (Array.isArray(feed.categories) && (feed.categories.length > 0 || this.isRemoteConfigInitialized)) {
            cb.onCategoriesUpdate(
              feed.categories as Category[],
              this.isRemoteConfigInitialized || feed.categories.length > 0
            );
          }
          if (Array.isArray(feed.pages) && (feed.pages.length > 0 || this.isRemoteConfigInitialized)) {
            cb.onPagesUpdate(feed.pages as Page[], this.isRemoteConfigInitialized || feed.pages.length > 0);
          }
          if (Array.isArray(feed.ads) && (feed.ads.length > 0 || this.isRemoteConfigInitialized)) {
            cb.onAdsUpdate(feed.ads as AdPlacement[], this.isRemoteConfigInitialized || feed.ads.length > 0);
          }
          if (Array.isArray(feed.comments) && (feed.comments.length > 0 || this.isRemoteConfigInitialized)) {
            cb.onCommentsUpdate(
              feed.comments.map((c: any) => ({ ...c, authorEmail: '' }) as Comment),
              this.isRemoteConfigInitialized || feed.comments.length > 0
            );
          }
          if (Array.isArray(feed.affiliateProducts)) {
            cb.onAffiliateProductsUpdate(feed.affiliateProducts as AffiliateProduct[], true);
          }
          this.markPublicFetchComplete();
          return;
        }
      }
      // Server responded — do not burst 7 parallel direct Firestore queries from public browsers
      return;
    } catch {
      // Only fall back to direct Firestore SDK below if endpoint is missing/unreachable in offline dev
    }

    if (!this.shouldRunPublicFetch()) return;

    try {
      const [cfgSnap, postsPage, catsSnap, pagesSnap, adsSnap, commentsSnap, affSnap] =
        await Promise.all([
          getDocs(query(collection(firestoreDb, 'config'), limit(5))),
          this.loadPublicPostsPage({ section: 'latest', limit: 10 }),
          getDocs(query(collection(firestoreDb, 'categories'), limit(40))),
          getDocs(query(collection(firestoreDb, 'pages'), where('status', '==', 'published'), limit(25))),
          getDocs(query(collection(firestoreDb, 'ads'), limit(20))),
          getDocs(query(collection(firestoreDb, 'comments'), where('status', '==', 'approved'), limit(30))),
          getDocs(query(collection(firestoreDb, 'affiliate_products'), where('status', '==', 'published'), limit(40))),
        ]);

      cfgSnap.docs.forEach((d) => {
        const data = d.data();
        if (d.id === 'site_settings') {
          this.isRemoteConfigInitialized = true;
          cb.onPublicSettingsUpdate(data as Partial<SystemSettings>);
        } else if (d.id === 'footer_config') {
          cb.onFooterConfigUpdate({
            aboutText: data.aboutText || '',
            publisherText: data.publisherText || '',
            copyrightText: data.copyrightText || '',
            columns: Array.isArray(data.columns) ? data.columns : [],
          });
        }
      });

      if (postsPage.posts.length > 0 || this.isRemoteConfigInitialized) {
        cb.onPostsUpdate(postsPage.posts, this.isRemoteConfigInitialized || postsPage.posts.length > 0, {
          hasMore: postsPage.hasMore,
          nextCursor: postsPage.nextCursor,
        });
      }
      if (!catsSnap.empty || this.isRemoteConfigInitialized) {
        cb.onCategoriesUpdate(
          catsSnap.docs.map((d) => d.data() as Category),
          this.isRemoteConfigInitialized || !catsSnap.empty
        );
      }
      if (!pagesSnap.empty || this.isRemoteConfigInitialized) {
        cb.onPagesUpdate(
          pagesSnap.docs.map((d) => d.data() as Page),
          this.isRemoteConfigInitialized || !pagesSnap.empty
        );
      }
      if (!adsSnap.empty || this.isRemoteConfigInitialized) {
        cb.onAdsUpdate(
          adsSnap.docs.map((d) => d.data() as AdPlacement),
          this.isRemoteConfigInitialized || !adsSnap.empty
        );
      }
      if (!commentsSnap.empty || this.isRemoteConfigInitialized) {
        cb.onCommentsUpdate(
          commentsSnap.docs.map((d) => ({ ...d.data(), authorEmail: '' }) as Comment),
          this.isRemoteConfigInitialized || !commentsSnap.empty
        );
      }
      cb.onAffiliateProductsUpdate(this.mapAffiliateDocs(affSnap.docs), true);
      this.markPublicFetchComplete();
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      handleFirestoreError(error, OperationType.LIST, 'public_sync');
    }
  }

  private attachPublicListeners(isAdmin: boolean) {
    if (!this.callbacks) return;
    if (!isAdmin) {
      void this.fetchPublicOnce();
      return;
    }
    const cb = this.callbacks;
    if (!this.isQuotaBackoffActive()) {
      void this.flushPendingSupabaseToFirebase();
    }

    // 1. Config (site_settings & footer_config) - live for admin CMS
    const unsubConfig = onSnapshot(
      query(collection(firestoreDb, 'config'), limit(5)),
      (snap) => {
        snap.docs.forEach((d) => {
          const data = d.data();
          if (d.id === 'site_settings') {
            this.isRemoteConfigInitialized = true;
            cb.onPublicSettingsUpdate(data as Partial<SystemSettings>);
          } else if (d.id === 'footer_config') {
            cb.onFooterConfigUpdate({
              aboutText: data.aboutText || '',
              publisherText: data.publisherText || '',
              copyrightText: data.copyrightText || '',
              columns: Array.isArray(data.columns) ? data.columns : [],
            });
          }
        });
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.GET, 'config');
      }
    );

    // 2. Posts: one-time paginated getDocs(limit(10)) — NO onSnapshot listener on full posts collection
    void this.loadAdminPostsPage({ pageSize: 10 }).then((pageRes) => {
      if (pageRes.posts.length > 0 || this.isRemoteConfigInitialized) {
        cb.onPostsUpdate(pageRes.posts, this.isRemoteConfigInitialized || pageRes.posts.length > 0, {
          hasMore: pageRes.hasMore,
          nextCursor: pageRes.lastCursor ? this.encodePostCursor(pageRes.lastCursor) : null,
        });
      }
    });

    // 3. Categories
    const unsubCats = onSnapshot(
      query(collection(firestoreDb, 'categories'), limit(30)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onCategoriesUpdate(
            snap.docs.map((d) => d.data() as Category),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'categories');
      }
    );

    // 4. Pages
    const unsubPages = onSnapshot(
      query(collection(firestoreDb, 'pages'), limit(30)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onPagesUpdate(
            snap.docs.map((d) => d.data() as Page),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'pages');
      }
    );

    // 5. Ads
    const unsubAds = onSnapshot(
      query(collection(firestoreDb, 'ads'), limit(20)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onAdsUpdate(
            snap.docs.map((d) => d.data() as AdPlacement),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'ads');
      }
    );

    // 6. Comments
    const unsubComments = onSnapshot(
      query(collection(firestoreDb, 'comments'), limit(20)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onCommentsUpdate(
            snap.docs.map((d) => ({ ...d.data(), authorEmail: '' }) as Comment),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'comments');
      }
    );

    // 7. Affiliate Products
    const unsubAffiliate = onSnapshot(
      query(collection(firestoreDb, 'affiliate_products'), limit(30)),
      (snap) => {
        cb.onAffiliateProductsUpdate(this.mapAffiliateDocs(snap.docs), true);
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'affiliate_products');
      }
    );

    this.unsubscribers.push(
      unsubConfig,
      unsubCats,
      unsubPages,
      unsubAds,
      unsubComments,
      unsubAffiliate
    );
  }

  private attachAdminListeners() {
    if (!this.callbacks) return;
    const cb = this.callbacks;

    const unsubTags = onSnapshot(
      query(collection(firestoreDb, 'tags'), limit(40)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onTagsUpdate(
            snap.docs.map((d) => d.data() as Tag),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'tags');
      }
    );

    // Base64 media docs can be up to 450KB each (~113 Enterprise read units per doc), so keep live listener very tight
    const unsubMedia = onSnapshot(
      query(collection(firestoreDb, 'media'), limit(3)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onMediaUpdate(
            snap.docs.map((d) => d.data() as MediaItem),
            this.isRemoteConfigInitialized || !snap.empty
          );
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'media');
      }
    );

    const unsubUsers = onSnapshot(
      query(collection(firestoreDb, 'users'), limit(20)),
      (snap) => {
        if (!snap.empty) cb.onUsersUpdate(snap.docs.map((d) => d.data() as User));
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'users');
      }
    );

    const unsubSubs = onSnapshot(
      query(collection(firestoreDb, 'subscribers'), limit(30)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onSubscribersUpdate(snap.docs.map((d) => d.data() as NewsletterSubscriber));
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'subscribers');
      }
    );

    const unsubCampaigns = onSnapshot(
      query(collection(firestoreDb, 'campaigns'), limit(20)),
      (snap) => {
        if (!snap.empty || this.isRemoteConfigInitialized) {
          cb.onCampaignsUpdate(snap.docs.map((d) => d.data() as NewsletterCampaign));
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'campaigns');
      }
    );

    const unsubLogs = onSnapshot(
      query(collection(firestoreDb, 'logs'), limit(20)),
      (snap) => {
        if (!snap.empty) {
          const logs = snap.docs.map((d) => d.data() as ActivityLog);
          logs.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
          cb.onLogsUpdate(logs.slice(0, 100));
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.LIST, 'logs');
      }
    );

    const unsubAdminConfig = onSnapshot(
      doc(firestoreDb, 'admin_config', 'system'),
      (snap) => {
        if (snap.exists()) {
          cb.onAdminSettingsUpdate(snap.data() as Partial<SystemSettings>);
        }
      },
      (error) => {
        this.recordQuotaBackoffIfNeeded(error);
        handleFirestoreError(error, OperationType.GET, 'admin_config/system');
      }
    );

    this.adminUnsubscribers.push(unsubTags, unsubMedia, unsubUsers, unsubSubs, unsubCampaigns, unsubLogs, unsubAdminConfig);
  }

  // -------------------------------------------------------------
  // Write Helpers (Admin Mutations -> Firestore Cloud)
  // -------------------------------------------------------------
  private async writeDocViaRest(
    collectionName: string,
    cleanId: string,
    payload: Record<string, any>
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    const projectId = firebaseConfig.projectId;
    const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(
      collectionName
    )}/${encodeURIComponent(cleanId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken(true);
        if (idToken) {
          headers.Authorization = `Bearer ${idToken}`;
        }
      } catch {
        const fallbackToken = await auth.currentUser.getIdToken().catch(() => '');
        if (fallbackToken) headers.Authorization = `Bearer ${fallbackToken}`;
      }
    }

    try {
      const res = await withTimeout(
        fetch(endpoint, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ fields: toFirestoreFields(payload) }),
        }),
        15000,
        'Firestore REST request timed out (offline)'
      );
      if (res.ok) {
        return { ok: true };
      }
      const errJson: any = await res.json().catch(() => ({}));
      const statusStr = String(errJson?.error?.status || `HTTP_${res.status}`).toLowerCase();
      const errMsg = String(errJson?.error?.message || res.statusText || 'REST write failed');
      return { ok: false, code: statusStr, message: errMsg };
    } catch (err: any) {
      return {
        ok: false,
        code: String(err?.code || 'network-error').toLowerCase(),
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private async deleteDocViaRest(
    collectionName: string,
    cleanId: string
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    const projectId = firebaseConfig.projectId;
    const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents/${encodeURIComponent(
      collectionName
    )}/${encodeURIComponent(cleanId)}?key=${encodeURIComponent(firebaseConfig.apiKey)}`;

    const headers: Record<string, string> = {};
    if (auth.currentUser) {
      try {
        const idToken = await auth.currentUser.getIdToken(true);
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      } catch {
        const fallbackToken = await auth.currentUser.getIdToken().catch(() => '');
        if (fallbackToken) headers.Authorization = `Bearer ${fallbackToken}`;
      }
    }

    try {
      const res = await withTimeout(
        fetch(endpoint, { method: 'DELETE', headers }),
        15000,
        'Firestore REST delete timed out (offline)'
      );
      if (res.ok || res.status === 404) {
        return { ok: true };
      }
      const errJson: any = await res.json().catch(() => ({}));
      const statusStr = String(errJson?.error?.status || `HTTP_${res.status}`).toLowerCase();
      const errMsg = String(errJson?.error?.message || res.statusText || 'REST delete failed');
      return { ok: false, code: statusStr, message: errMsg };
    } catch (err: any) {
      return {
        ok: false,
        code: String(err?.code || 'network-error').toLowerCase(),
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }

  private classifyWriteFailure(
    rawCode: string,
    rawMsg: string
  ): {
    reason: 'permission_denied' | 'quota_exceeded' | 'network_or_quota' | 'error';
    message: string;
  } {
    const code = rawCode.toLowerCase();
    const msg = rawMsg.toLowerCase();
    if (
      code.includes('permission-denied') ||
      code.includes('permission_denied') ||
      code.includes('unauthenticated') ||
      code.includes('http_401') ||
      code.includes('http_403') ||
      /permission|missing or insufficient/i.test(rawMsg)
    ) {
      return {
        reason: 'permission_denied',
        message:
          'ফায়ারবেস পারমিশন পাওয়া যায়নি—অনুমোদিত অ্যাডমিন জিমেইল দিয়ে পুনরায় Google Sign In করুন অথবা লেখার সাইজ/ফিল্ড যাচাই করুন।',
      };
    }
    if (
      code.includes('resource-exhausted') ||
      code.includes('resource_exhausted') ||
      code.includes('http_429') ||
      /quota/i.test(msg)
    ) {
      this.recordQuotaBackoffIfNeeded('429 quota resource_exhausted');
      return {
        reason: 'quota_exceeded',
        message:
          'Firebase-এর দৈনিক ফ্রি লিমিট (Quota) সাময়িকভাবে শেষ হয়েছে। আগামীকাল কোটা রিসেট হবে অথবা Blaze প্ল্যান প্রয়োজন।',
      };
    }
    if (
      code.includes('unavailable') ||
      code.includes('deadline-exceeded') ||
      code.includes('aborted') ||
      code.includes('network') ||
      /unavailable|offline|network|failed to fetch|timed out|backend didn't respond/i.test(msg)
    ) {
      return {
        reason: 'network_or_quota',
        message: `ইন্টারনেট বা ফায়ারবেস সংযোগে সমস্যা হয়েছে (${rawCode || 'offline'})। অনুগ্রহ করে একটু পর আবার সেভ করুন।`,
      };
    }
    return {
      reason: 'error',
      message: `ক্লাউডে সেভ ব্যর্থ হয়েছে (${rawCode || 'error'}): ${rawMsg}`,
    };
  }

  public async writeDocDetailed(
    collectionName: string,
    id: string,
    payload: Record<string, any>
  ): Promise<{
    ok: boolean;
    reason?: 'auth_required' | 'permission_denied' | 'quota_exceeded' | 'network_or_quota' | 'error';
    message?: string;
  }> {
    const needsAdminAuth = collectionName !== 'comments' && collectionName !== 'subscribers';
    if (needsAdminAuth && !isFirebaseAdminUser()) {
      await waitForAuthReady(2500);
    }
    if (needsAdminAuth && !isFirebaseAdminUser()) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app:firebase-auth-required', { detail: { collectionName, id } }));
      }
      return {
        ok: false,
        reason: 'auth_required',
        message: 'Google Admin সেশন সংযুক্ত নেই। লাইভ সার্ভারে স্থায়ীভাবে সেভ করতে Google দিয়ে Sign In করুন।',
      };
    }
    const cleanId = safeId(id);
    const path = `${collectionName}/${cleanId}`;
    try {
      await withTimeout(
        setDoc(doc(firestoreDb, collectionName, cleanId), payload),
        12000,
        'Firestore WebChannel write timed out (unavailable)'
      );
      if (needsAdminAuth) {
        void this.mirrorMutationToSupabase('upsert', collectionName, cleanId, payload, false);
      }
      return { ok: true };
    } catch (error: any) {
      const rawCode = String(error?.code || '').toLowerCase();
      const rawMsg = error instanceof Error ? error.message : String(error);

      // Automatic HTTPS REST fallback when WebChannel / IndexedDB persistence stalls or reports unavailable/permission-stale
      const shouldTryRestFallback =
        !rawCode.includes('resource-exhausted') &&
        !/quota/i.test(rawMsg) &&
        !rawCode.includes('invalid-argument');

      if (shouldTryRestFallback) {
        const restRes = await this.writeDocViaRest(collectionName, cleanId, payload);
        if (restRes.ok) {
          if (needsAdminAuth) {
            void this.mirrorMutationToSupabase('upsert', collectionName, cleanId, payload, false);
          }
          return { ok: true };
        }
        try {
          handleFirestoreError(new Error(`${restRes.code}: ${restRes.message}`), OperationType.WRITE, path);
        } catch {
          // Error JSON already logged to console via handleFirestoreError
        }
        const classified = this.classifyWriteFailure(restRes.code, restRes.message);
        if (
          needsAdminAuth &&
          (classified.reason === 'quota_exceeded' || classified.reason === 'network_or_quota')
        ) {
          const sbSaved = await this.mirrorMutationToSupabase('upsert', collectionName, cleanId, payload, true);
          if (sbSaved) {
            return {
              ok: true,
              message: 'Firebase লিমিট শেষ—Supabase ব্যাকআপে সেভ হয়েছে, Firebase চালু হলে অটো সিঙ্ক হবে।',
            };
          }
        }
        return { ok: false, ...classified };
      }

      try {
        handleFirestoreError(error, OperationType.WRITE, path);
      } catch {
        // Error JSON already logged to console via handleFirestoreError
      }
      const classified = this.classifyWriteFailure(rawCode, rawMsg);
      if (
        needsAdminAuth &&
        (classified.reason === 'quota_exceeded' || classified.reason === 'network_or_quota')
      ) {
        const sbSaved = await this.mirrorMutationToSupabase('upsert', collectionName, cleanId, payload, true);
        if (sbSaved) {
          return {
            ok: true,
            message: 'Firebase লিমিট শেষ—Supabase ব্যাকআপে সেভ হয়েছে, Firebase চালু হলে অটো সিঙ্ক হবে।',
          };
        }
      }
      return { ok: false, ...classified };
    }
  }

  public async writeDoc(collectionName: string, id: string, payload: Record<string, any>): Promise<boolean> {
    const res = await this.writeDocDetailed(collectionName, id, payload);
    return res.ok;
  }

  public async deleteRemoteDocDetailed(
    collectionName: string,
    id: string
  ): Promise<{
    ok: boolean;
    reason?: 'auth_required' | 'permission_denied' | 'quota_exceeded' | 'network_or_quota' | 'error';
    message?: string;
  }> {
    if (!isFirebaseAdminUser()) {
      await waitForAuthReady(2500);
    }
    if (!isFirebaseAdminUser()) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app:firebase-auth-required', { detail: { collectionName, id } }));
      }
      return {
        ok: false,
        reason: 'auth_required',
        message: 'Google Admin সেশন সংযুক্ত নেই। ডিলিট করতে Google দিয়ে Sign In করুন।',
      };
    }
    const cleanId = safeId(id);
    const path = `${collectionName}/${cleanId}`;
    try {
      await withTimeout(
        deleteDoc(doc(firestoreDb, collectionName, cleanId)),
        12000,
        'Firestore WebChannel delete timed out (unavailable)'
      );
      void this.mirrorMutationToSupabase('delete', collectionName, cleanId, undefined, false);
      return { ok: true };
    } catch (error: any) {
      const rawCode = String(error?.code || '').toLowerCase();
      const rawMsg = error instanceof Error ? error.message : String(error);

      if (!rawCode.includes('resource-exhausted') && !/quota/i.test(rawMsg)) {
        const restRes = await this.deleteDocViaRest(collectionName, cleanId);
        if (restRes.ok) {
          void this.mirrorMutationToSupabase('delete', collectionName, cleanId, undefined, false);
          return { ok: true };
        }
        try {
          handleFirestoreError(new Error(`${restRes.code}: ${restRes.message}`), OperationType.DELETE, path);
        } catch {
          // Logged via handleFirestoreError
        }
        const classified = this.classifyWriteFailure(restRes.code, restRes.message);
        if (classified.reason === 'quota_exceeded' || classified.reason === 'network_or_quota') {
          const sbDeleted = await this.mirrorMutationToSupabase('delete', collectionName, cleanId, undefined, true);
          if (sbDeleted) {
            return { ok: true };
          }
        }
        return { ok: false, reason: classified.reason, message: classified.message };
      }

      try {
        handleFirestoreError(error, OperationType.DELETE, path);
      } catch {
        // Logged via handleFirestoreError
      }
      const sbDeleted = await this.mirrorMutationToSupabase('delete', collectionName, cleanId, undefined, true);
      if (sbDeleted) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: 'error',
        message: `সার্ভার থেকে ডিলিট করা যায়নি: ${rawMsg}`,
      };
    }
  }

  public async deleteRemoteDoc(collectionName: string, id: string): Promise<void> {
    await this.deleteRemoteDocDetailed(collectionName, id);
  }

  public async incrementPostViewsRemote(postId: string): Promise<void> {
    if (this.isQuotaBackoffActive()) return;
    const cleanId = safeId(postId);
    const path = `posts/${cleanId}`;
    try {
      await updateDoc(doc(firestoreDb, 'posts', cleanId), { views: increment(1) });
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      // Ignore only not-found for unseeded drafts; log permission diagnostics for monitoring
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        console.warn(`Firestore view increment permission warning on ${path}:`, msg);
      }
    }
  }

  public async incrementAffiliateClickRemote(productId: string): Promise<void> {
    if (this.isQuotaBackoffActive()) return;
    const cleanId = safeId(productId);
    const path = `affiliate_products/${cleanId}`;
    try {
      await updateDoc(doc(firestoreDb, 'affiliate_products', cleanId), { clicks: increment(1) });
    } catch (error) {
      this.recordQuotaBackoffIfNeeded(error);
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        console.warn(`Firestore affiliate click increment warning on ${path}:`, msg);
      }
    }
  }
}

export const firestoreSync = new FirestoreSyncService();
