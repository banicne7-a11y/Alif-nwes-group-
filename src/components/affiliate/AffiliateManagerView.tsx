import React, { useState, useRef } from 'react';
import {
  ShoppingBag,
  Plus,
  Search,
  ExternalLink,
  Edit3,
  Trash2,
  Copy,
  Check,
  Upload,
  Image as ImageIcon,
  Star,
  MousePointerClick,
  Tag,
  X,
  Eye,
  EyeOff,
  Loader2,
  Sparkles,
  Share2,
} from 'lucide-react';
import { db } from '../../services/db';
import { AffiliateProduct } from '../../types';
import { compressAndUploadGalleryImage } from '../../utils/imageUpload';
import {
  buildAmazonAffiliateUrl,
  extractAmazonAsin,
  getAffiliateProductPath,
  isValidExternalUrl,
  normalizeAffiliateTag,
} from '../../utils/affiliateUrl';
import { toast } from '../../services/toast';
import { navigateTo } from '../../services/router';

interface AffiliateManagerViewProps {
  onOpenPublicStore?: () => void;
}

const DEFAULT_CATEGORIES = [
  'Tech & Gadgets',
  'Home & Kitchen',
  'Office & Workspace',
  'Health & Wellness',
  'Books & Learning',
  'Travel & Gear',
  'Fashion & Accessories',
  'Top Deals',
];

export const AffiliateManagerView: React.FC<AffiliateManagerViewProps> = ({
  onOpenPublicStore,
}) => {
  const [products, setProducts] = useState<AffiliateProduct[]>(() => db.getAffiliateProducts());
  const [settings, setSettings] = useState(() => db.getSettings());
  const [storeTagInput, setStoreTagInput] = useState(() => db.getSettings().amazonAffiliateTag || '');
  const [savingTag, setSavingTag] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedProductId, setCopiedProductId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Modal state for Add / Edit
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [brand, setBrand] = useState('');
  const [category, setCategory] = useState('Tech & Gadgets');
  const [amazonUrl, setAmazonUrl] = useState('');
  const [asin, setAsin] = useState('');
  const [price, setPrice] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [badgeText, setBadgeText] = useState('');
  const [ratingInput, setRatingInput] = useState('');
  const [reviewCountInput, setReviewCountInput] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isFeatured, setIsFeatured] = useState(false);
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    const unsub = db.subscribe(() => {
      setProducts([...db.getAffiliateProducts()]);
      const latest = db.getSettings();
      setSettings(latest);
    });
    return unsub;
  }, []);

  const publicStoreUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/affiliated-produts`
      : 'https://www.official1.online/affiliated-produts';

  const handleCopyStoreLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(publicStoreUrl);
      setCopiedUrl(true);
      toast.success('Copied /affiliated-produts link!');
      setTimeout(() => setCopiedUrl(false), 2500);
    }
  };

  const handleSaveStoreTag = (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTag(true);
    const cleaned = normalizeAffiliateTag(storeTagInput);
    setStoreTagInput(cleaned);
    db.updateSettings({ amazonAffiliateTag: cleaned });
    setSavingTag(false);
    toast.success(
      cleaned
        ? `Amazon Store Tag "${cleaned}" saved. Raw amazon.com links will auto-include ?tag=${cleaned}.`
        : 'Amazon Store Tag cleared.'
    );
  };

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setBrand('');
    setCategory('Tech & Gadgets');
    setAmazonUrl('');
    setAsin('');
    setPrice('');
    setOriginalPrice('');
    setBadgeText('');
    setRatingInput('');
    setReviewCountInput('');
    setDescription('');
    setImageUrl('');
    setIsFeatured(false);
    setStatus('published');
    setShowMediaPicker(false);
  };

  const openAddModal = () => {
    resetForm();
    setIsModalOpen(true);
  };

  const openEditModal = (item: AffiliateProduct) => {
    setEditingId(item.id);
    setTitle(item.title);
    setBrand(item.brand || '');
    setCategory(item.category || 'Tech & Gadgets');
    setAmazonUrl(item.amazonUrl);
    setAsin(item.asin || extractAmazonAsin(item.amazonUrl));
    setPrice(item.price || '');
    setOriginalPrice(item.originalPrice || '');
    setBadgeText(item.badgeText || '');
    setRatingInput(item.rating !== undefined && item.rating > 0 ? String(item.rating) : '');
    setReviewCountInput(
      item.reviewCount !== undefined && item.reviewCount > 0 ? String(item.reviewCount) : ''
    );
    setDescription(item.description || '');
    setImageUrl(item.imageUrl || '');
    setIsFeatured(!!item.isFeatured);
    setStatus(item.status === 'draft' ? 'draft' : 'published');
    setShowMediaPicker(false);
    setIsModalOpen(true);
  };

  const handleAmazonUrlChange = (val: string) => {
    setAmazonUrl(val);
    const detected = extractAmazonAsin(val);
    if (detected && !asin) {
      setAsin(detected);
    }
  };

  const handleUploadGalleryImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImage(true);
    try {
      const result = await compressAndUploadGalleryImage(file, { preferWebp: true });
      setImageUrl(result.url);
      toast.success('Product image uploaded from gallery.');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to upload image.');
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingProduct) return;
    if (!title.trim()) {
      toast.error('Please enter a product title.');
      return;
    }
    if (!isValidExternalUrl(amazonUrl)) {
      toast.error('Please paste a valid Amazon link starting with https://');
      return;
    }

    const parsedRating = ratingInput.trim() ? Number.parseFloat(ratingInput) : undefined;
    const parsedReviews = reviewCountInput.trim()
      ? Number.parseInt(reviewCountInput.replace(/[^0-9]/g, ''), 10)
      : undefined;

    setIsSavingProduct(true);
    try {
      const res = await db.saveAffiliateProductAsync({
        id: editingId || undefined,
        title: title.trim(),
        brand: brand.trim(),
        category: category.trim() || 'Tech & Gadgets',
        amazonUrl: amazonUrl.trim(),
        asin: (asin || extractAmazonAsin(amazonUrl)).trim().toUpperCase(),
        price: price.trim(),
        originalPrice: originalPrice.trim(),
        badgeText: badgeText.trim(),
        rating:
          parsedRating !== undefined && Number.isFinite(parsedRating)
            ? Math.min(5, Math.max(0, Math.round(parsedRating * 10) / 10))
            : 0,
        reviewCount:
          parsedReviews !== undefined && Number.isFinite(parsedReviews)
            ? Math.max(0, parsedReviews)
            : 0,
        description: description.trim(),
        imageUrl: imageUrl.trim(),
        isFeatured,
        status,
      });

      if (res.synced) {
        toast.success(
          editingId ? 'Product updated & saved to cloud!' : 'Product added & saved to /affiliated-produts!'
        );
        setIsModalOpen(false);
        resetForm();
      } else {
        toast.error(
          res.errorMessage ||
            'লাইভ সার্ভারে সেভ হয়নি—Google দিয়ে Sign In করে আবার Save চাপুন (আপনার তথ্য মুছেনি)।'
        );
      }
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleToggleStatus = async (item: AffiliateProduct) => {
    const nextStatus = item.status === 'published' ? 'draft' : 'published';
    const res = await db.saveAffiliateProductAsync({
      ...item,
      status: nextStatus,
    });
    if (res.synced) {
      toast.success(nextStatus === 'published' ? 'Product is now Live' : 'Product moved to Draft');
    } else {
      toast.error(res.errorMessage || 'স্ট্যাটাস ক্লাউডে আপডেট হয়নি—Google Sign In যাচাই করুন।');
    }
  };

  const publishedCount = products.filter((p) => p.status === 'published').length;
  const draftCount = products.filter((p) => p.status === 'draft').length;
  const totalClicks = products.reduce((sum, p) => sum + (p.clicks || 0), 0);

  const filteredProducts = products.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        (p.brand || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.asin || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const mediaItems = db.getMedia().filter((m) => m.type === 'image');

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
            Admin / Amazon Affiliate
          </p>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-0.5 flex items-center gap-2.5">
            <ShoppingBag className="w-6 h-6 text-amber-600" />
            <span>Amazon Affiliate Storefront</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Share Amazon products directly to{' '}
            <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">
              /affiliated-produts
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleCopyStoreLink}
            className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors"
          >
            {copiedUrl ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
            <span>{copiedUrl ? 'Link Copied' : 'Copy Link'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (onOpenPublicStore) {
                onOpenPublicStore();
              } else {
                navigateTo('/affiliated-produts');
              }
            }}
            className="min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            <span>View Live Store</span>
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold whitespace-nowrap shadow-xs cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* Metrics Strip (Real Firestore numbers only) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Products</p>
          <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1 tabular-nums">
            {products.length}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Published Live</p>
          <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {publishedCount}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Saved Drafts</p>
          <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {draftCount}
          </p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <MousePointerClick className="w-3.5 h-3.5 text-sky-500" />
            <span>Amazon Clicks</span>
          </p>
          <p className="text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">
            {totalClicks.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Amazon Associate Store Tag Bar */}
      <form
        onSubmit={handleSaveStoreTag}
        className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-white">
            <Tag className="w-4 h-4 text-amber-600" />
            <span>Amazon Associate Store ID (Optional Auto-Tag)</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            আপনার Amazon Tracking ID (যেমন <span className="font-mono">official1-20</span>) দিলে সাধারণ{' '}
            <span className="font-mono">amazon.com</span> লিংকের শেষে অটোমেটিক{' '}
            <span className="font-mono">?tag=...</span> যুক্ত হবে। শর্ট <span className="font-mono">amzn.to</span> লিংক অপরিবর্তিত থাকবে।
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 w-full md:w-auto">
          <input
            type="text"
            value={storeTagInput}
            onChange={(e) => setStoreTagInput(e.target.value)}
            placeholder="e.g. yourtag-20"
            className="min-h-[44px] flex-1 md:w-52 px-3.5 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
          />
          <button
            type="submit"
            disabled={savingTag}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 text-white text-xs font-bold whitespace-nowrap cursor-pointer transition-colors"
          >
            {savingTag ? 'Saving...' : 'Save Tag'}
          </button>
        </div>
      </form>

      {/* Search & Filter Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by product name, brand, category, or ASIN..."
            className="min-h-[44px] w-full pl-10 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1">
          {(['all', 'published', 'draft'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer transition-colors ${
                statusFilter === tab
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Product List / Empty State */}
      {filteredProducts.length === 0 ? (
        <div className="p-10 rounded-2xl bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 flex items-center justify-center mx-auto">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {products.length === 0 ? 'No Amazon products shared yet' : 'No matching products'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {products.length === 0
                ? 'Paste an Amazon product link, add its photo and price, and publish it directly to /affiliated-produts.'
                : 'Try adjusting your search or filter tabs.'}
            </p>
          </div>
          {products.length === 0 && (
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add First Amazon Product</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
          {filteredProducts.map((item) => {
            const finalHref = buildAmazonAffiliateUrl(item.amazonUrl, settings.amazonAffiliateTag);
            return (
              <div
                key={item.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div className="w-16 h-16 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0 flex items-center justify-center">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ShoppingBag className="w-6 h-6 text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="text-amber-700 dark:text-amber-400 uppercase tracking-wide">
                        {item.category}
                      </span>
                      {item.brand && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-500 dark:text-slate-400">{item.brand}</span>
                        </>
                      )}
                      {item.isFeatured && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                            <Star className="w-3 h-3 fill-amber-500 text-amber-500" /> Featured
                          </span>
                        </>
                      )}
                      {item.asin && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="font-mono text-slate-400">ASIN {item.asin}</span>
                        </>
                      )}
                      {db.isItemPendingSync('affiliateProducts', item.id) && (
                        <>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-rose-600 dark:text-rose-400 font-bold">
                            Pending Cloud Sync
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-2">
                      {item.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      {item.price && (
                        <span className="font-extrabold text-slate-900 dark:text-white tabular-nums">
                          {item.price}
                        </span>
                      )}
                      {item.originalPrice && (
                        <span className="text-slate-400 line-through tabular-nums">
                          {item.originalPrice}
                        </span>
                      )}
                      {((item.rating && item.rating > 0) || (item.reviewCount && item.reviewCount > 0)) ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold tabular-nums">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                          {item.rating && item.rating > 0 ? item.rating.toFixed(1) : ''}
                          {item.reviewCount && item.reviewCount > 0
                            ? ` (${item.reviewCount.toLocaleString()} reviews)`
                            : ''}
                        </span>
                      ) : null}
                      <span className="text-slate-400 tabular-nums">
                        {(item.clicks || 0).toLocaleString()} {(item.clicks || 0) === 1 ? 'click' : 'clicks'}
                      </span>
                      <a
                        href={finalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 font-semibold"
                      >
                        <span>Test Amazon Link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>

                {/* Row Actions (>=44px tap targets) */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleStatus(item)}
                    className={`min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors ${
                      item.status === 'published'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {item.status === 'published' ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Live</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Draft</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const prodPath = getAffiliateProductPath(item);
                      const origin =
                        typeof window !== 'undefined' && window.location?.origin
                          ? window.location.origin
                          : 'https://www.official1.online';
                      const fullUrl = `${origin}${prodPath}`;
                      if (typeof navigator !== 'undefined' && (navigator as any).share) {
                        try {
                          await (navigator as any).share({
                            title: item.title,
                            text: item.description || item.title,
                            url: fullUrl,
                          });
                          return;
                        } catch {
                          // fallback to clipboard
                        }
                      }
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        navigator.clipboard.writeText(fullUrl);
                        setCopiedProductId(item.id);
                        toast.success('প্রোডাক্টের শেয়ার লিংক কপি হয়েছে!');
                        setTimeout(() => {
                          setCopiedProductId((prev) => (prev === item.id ? null : prev));
                        }, 2400);
                      }
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {copiedProductId === item.id ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(item)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>

                  {confirmDeleteId === item.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await db.deleteAffiliateProductAsync(item.id);
                          setConfirmDeleteId(null);
                          if (res.synced) {
                            toast.success('Product deleted from live storefront.');
                          } else {
                            toast.error(res.errorMessage || 'সার্ভার থেকে ডিলিট হয়নি—Google Sign In যাচাই করুন।');
                          }
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      title="Delete Product"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4">
          <div className="bg-white dark:bg-slate-900 w-full max-w-2xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-5 h-5 text-amber-600" />
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {editingId ? 'Edit Amazon Product' : 'Share New Amazon Product'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              {/* Amazon Affiliate URL */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">
                  Amazon Affiliate Link * (amzn.to or amazon.com/dp/...)
                </label>
                <input
                  type="url"
                  required
                  value={amazonUrl}
                  onChange={(e) => handleAmazonUrlChange(e.target.value)}
                  placeholder="https://amzn.to/... or https://www.amazon.com/dp/..."
                  className="min-h-[44px] w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
                {settings.amazonAffiliateTag && amazonUrl && (
                  <p className="text-[11px] text-slate-500 truncate font-mono">
                    Final link: {buildAmazonAffiliateUrl(amazonUrl, settings.amazonAffiliateTag)}
                  </p>
                )}
              </div>

              {/* Product Title */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">
                  Product Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Sony WH-1000XM5 Wireless Noise Canceling Headphones"
                  className="min-h-[44px] w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Brand + Category + ASIN */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    Brand
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="e.g. Sony, Apple, Anker"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    Category
                  </label>
                  <input
                    type="text"
                    list="aff-category-suggestions"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Tech & Gadgets"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                  <datalist id="aff-category-suggestions">
                    {DEFAULT_CATEGORIES.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    ASIN (Auto-detected)
                  </label>
                  <input
                    type="text"
                    value={asin}
                    onChange={(e) => setAsin(e.target.value.toUpperCase())}
                    placeholder="B09XS7JWHH"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              {/* Price + Original Price + Short Highlight Label */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    Current Price
                  </label>
                  <input
                    type="text"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="e.g. $29.99"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    Original / List Price
                  </label>
                  <input
                    type="text"
                    value={originalPrice}
                    onChange={(e) => setOriginalPrice(e.target.value)}
                    placeholder="e.g. $49.99"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">
                    Note Label (Optional)
                  </label>
                  <input
                    type="text"
                    value={badgeText}
                    onChange={(e) => setBadgeText(e.target.value)}
                    placeholder="e.g. Editor's Pick"
                    className="min-h-[44px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Amazon Review Stars & Review Count */}
              <div className="p-3.5 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-500" />
                    <span>Amazon Review Stars &amp; Total Reviews</span>
                  </label>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((starVal) => {
                      const curr = Number.parseFloat(ratingInput || '0') || 0;
                      return (
                        <button
                          key={starVal}
                          type="button"
                          onClick={() => setRatingInput(String(starVal))}
                          title={`Set ${starVal} stars`}
                          className="p-1 cursor-pointer hover:scale-110 transition-transform"
                        >
                          <Star
                            className={`w-4 h-4 ${
                              curr >= starVal
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                      Star Rating (0.0 – 5.0)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="5"
                      value={ratingInput}
                      onChange={(e) => setRatingInput(e.target.value)}
                      placeholder="যেমন: 4.8"
                      className="min-h-[42px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                      Total Reviews Count (কতটি রিভিউ আছে)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="10000000"
                      value={reviewCountInput}
                      onChange={(e) => setReviewCountInput(e.target.value)}
                      placeholder="যেমন: 1250"
                      className="min-h-[42px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>
                </div>
              </div>

              {/* Product Image (Gallery Upload + Media Picker + URL Paste) */}
              <div className="space-y-2 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-700 dark:text-slate-200">
                    Product Image (Gallery Upload or URL)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadGalleryImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                    >
                      {uploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5" />
                      )}
                      <span>{uploadingImage ? 'Uploading...' : 'Phone Gallery'}</span>
                    </button>

                    {mediaItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowMediaPicker(!showMediaPicker)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                        <span>Media Library</span>
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="Or paste product image URL (https://m.media-amazon.com/...)"
                  className="min-h-[42px] w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />

                {showMediaPicker && mediaItems.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 pt-2 max-h-36 overflow-y-auto">
                    {mediaItems.slice(0, 18).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setImageUrl(m.url);
                          setShowMediaPicker(false);
                        }}
                        className="aspect-square rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 hover:ring-2 hover:ring-amber-500 cursor-pointer"
                      >
                        <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}

                {imageUrl && (
                  <div className="flex items-center gap-3 pt-1">
                    <img
                      src={imageUrl}
                      alt="Preview"
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover border border-slate-200 dark:border-slate-700 bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="text-red-600 hover:underline font-bold cursor-pointer"
                    >
                      Remove Image
                    </button>
                  </div>
                )}
              </div>

              {/* Short Description */}
              <div className="space-y-1.5">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">
                  Why Recommend It (Short Note)
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Write a concise, helpful summary of key specs or why readers love this item..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-amber-500"
                />
              </div>

              {/* Featured & Publish Status */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200 cursor-pointer min-h-[40px]">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="w-4 h-4 accent-amber-600 rounded"
                  />
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>Pin as Featured Pick</span>
                </label>

                <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setStatus('published')}
                    className={`min-h-[36px] px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      status === 'published'
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Publish Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatus('draft')}
                    className={`min-h-[36px] px-3 py-1 rounded-lg font-bold cursor-pointer ${
                      status === 'draft'
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Save Draft
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSavingProduct}
                  onClick={() => setIsModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProduct || uploadingImage}
                  className="min-h-[44px] px-6 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-extrabold cursor-pointer shadow-xs inline-flex items-center gap-2"
                >
                  {isSavingProduct && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {isSavingProduct
                      ? 'Saving to Cloud...'
                      : editingId
                      ? 'Save Changes'
                      : 'Share to Storefront'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
