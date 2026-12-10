import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  Lock,
  MousePointerClick,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  PortfolioConfig,
  PortfolioProject,
  PortfolioTemplateKey,
} from '../../types';
import {
  createDefaultPortfolioConfig,
  deletePortfolioProjectAsync,
  extractSlugFromInput,
  fetchAdminPortfolioState,
  generateSecretSlug,
  getStarterSampleProjects,
  resolvePortfolioImage,
  savePortfolioConfigAsync,
  savePortfolioProjectAsync,
  TEMPLATE_PREVIEW_IMAGES,
} from '../../services/portfolioService';
import { db } from '../../services/db';
import { auth, onAuthStateChanged } from '../../services/firebase';
import { isFirebaseAdminUser } from '../../services/firestoreSync';
import { compressAndUploadGalleryImage } from '../../utils/imageUpload';
import { toast } from '../../services/toast';

interface DemoPortfolioManagerViewProps {
  onOpenPublicPortfolio: (secretSlug: string) => void;
}

const DEMO_CATEGORIES = [
  'E-Commerce',
  'Agency & Business',
  'SaaS & Web App',
  'News & Editorial',
  'Landing Page',
  'Personal Portfolio',
  'Booking & Services',
];

const TEMPLATE_OPTIONS: Array<{
  key: Exclude<PortfolioTemplateKey, ''>;
  label: string;
  desc: string;
}> = [
  {
    key: 'ecommerce',
    label: 'Luxury E-Commerce Storefront',
    desc: 'Interactive product filter, quick cart bag & checkout drawer',
  },
  {
    key: 'agency',
    label: 'Digital Agency Landing Page',
    desc: 'Split editorial hero, case study proof & interactive quote form',
  },
  {
    key: 'saas',
    label: 'Financial SaaS Web Dashboard',
    desc: 'Quarter switcher, tabular metrics & interactive analytics view',
  },
  {
    key: 'editorial',
    label: 'Modern Digital News & Magazine',
    desc: 'Multi-column editorial layout with category tabs & reader view',
  },
];

export const DemoPortfolioManagerView: React.FC<DemoPortfolioManagerViewProps> = ({
  onOpenPublicPortfolio,
}) => {
  const [loading, setLoading] = useState(true);
  const [authMissing, setAuthMissing] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'demos' | 'settings'>('demos');
  const [savedSlug, setSavedSlug] = useState<string>('');
  const [hasSavedConfig, setHasSavedConfig] = useState(false);

  const [config, setConfig] = useState<PortfolioConfig>(() => createDefaultPortfolioConfig());
  const [accessPinInput, setAccessPinInput] = useState('');
  const [showPinText, setShowPinText] = useState(false);

  const [projects, setProjects] = useState<PortfolioProject[]>([]);
  const [savingConfig, setSavingConfig] = useState(false);
  const [seedingSamples, setSeedingSamples] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Project Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [projTitle, setProjTitle] = useState('');
  const [projCategory, setProjCategory] = useState('E-Commerce');
  const [projSourceMode, setProjSourceMode] = useState<'external' | 'template'>('external');
  const [projTemplateKey, setProjTemplateKey] = useState<Exclude<PortfolioTemplateKey, ''>>('ecommerce');
  const [projLiveUrl, setProjLiveUrl] = useState('');
  const [projTagline, setProjTagline] = useState('');
  const [projDescription, setProjDescription] = useState('');
  const [projTechStack, setProjTechStack] = useState('');
  const [projDeliveryTime, setProjDeliveryTime] = useState('3-4 Days');
  const [projHighlightsText, setProjHighlightsText] = useState('');
  const [projImageUrl, setProjImageUrl] = useState('');
  const [projFeatured, setProjFeatured] = useState(false);
  const [projStatus, setProjStatus] = useState<'published' | 'draft'>('published');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [savingProject, setSavingProject] = useState(false);
  const [showMediaPicker, setShowMediaPicker] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastAuthUidRef = useRef<string | null>(auth.currentUser?.uid ?? null);

  const loadState = async () => {
    setLoading(true);
    try {
      const state = await fetchAdminPortfolioState();
      setAuthMissing(Boolean(state.authMissing));
      setLastError(state.error || null);
      if (state.config) {
        setConfig(state.config);
        setSavedSlug(state.config.secretSlug);
        setHasSavedConfig(true);
      } else {
        const draft = createDefaultPortfolioConfig();
        setConfig(draft);
        setSavedSlug('');
        setHasSavedConfig(false);
      }
      setAccessPinInput(state.accessPin || '');
      setProjects(state.projects);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;
    loadState();
    const unsub = onAuthStateChanged(auth, (user) => {
      const nextUid = user?.uid ?? null;
      if (mounted && nextUid !== lastAuthUidRef.current) {
        lastAuthUidRef.current = nextUid;
        loadState();
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://www.official1.online';

  const normalizedDisplaySlug = extractSlugFromInput(config.secretSlug || '') || 'studio';
  const normalizedCurrentSlug = extractSlugFromInput(config.secretSlug || '');
  const isSlugDirty =
    hasSavedConfig && Boolean(normalizedCurrentSlug) && normalizedCurrentSlug !== savedSlug;
  const secretShareUrl = `${origin}/p/${encodeURIComponent(normalizedDisplaySlug)}`;

  const handleCopySecretUrl = () => {
    if (!hasSavedConfig || isSlugDirty) {
      toast.info('নতুন লিংকটি চালু করতে প্রথমে "Save & Activate Link" বাটনে ক্লিক করে সেভ করুন।');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(secretShareUrl);
      setCopiedUrl(true);
      toast.success('Private portfolio link copied!');
      setTimeout(() => setCopiedUrl(false), 2500);
    }
  };

  const handleSaveConfig = async (
    e?: React.FormEvent,
    customOverride?: PortfolioConfig
  ): Promise<string | null> => {
    if (e) e.preventDefault();
    if (savingConfig) return null;
    if (!isFirebaseAdminUser()) {
      const msg = 'লাইভ সার্ভারে সেভ করতে আগে Google দিয়ে Sign In করুন।';
      setAuthMissing(true);
      setLastError(msg);
      toast.error(msg);
      window.dispatchEvent(new CustomEvent('app:firebase-auth-required'));
      return null;
    }

    const targetCfg = customOverride || config;
    const cleanSlug = extractSlugFromInput(targetCfg.secretSlug || targetCfg.id);
    if (!cleanSlug || cleanSlug.length < 4) {
      const msg = 'Secret URL Slug কমপক্ষে ৪ অক্ষরের হতে হবে (যেমন: my-fiverr-demos)।';
      setLastError(msg);
      toast.error(msg);
      return null;
    }
    if (targetCfg.requirePin && !accessPinInput.trim() && !targetCfg.pinHash) {
      const msg = 'PIN Lock চালু করলে একটি Access Code / PIN দিন।';
      setLastError(msg);
      toast.error(msg);
      return null;
    }

    setSavingConfig(true);
    setLastError(null);
    try {
      const res = await savePortfolioConfigAsync(
        { ...targetCfg, secretSlug: cleanSlug, id: cleanSlug },
        savedSlug || undefined,
        targetCfg.requirePin ? accessPinInput : ''
      );
      if (res.ok) {
        setConfig(res.config);
        setSavedSlug(res.config.secretSlug);
        setHasSavedConfig(true);
        setAuthMissing(false);
        setLastError(null);
        toast.success('প্রাইভেট পোর্টফোলিও লিংক, হেডার ও ফুটার স্থায়ীভাবে সেভ হয়েছে!');
        return res.config.secretSlug;
      } else {
        const msg = res.message || 'সেভ করতে সমস্যা হয়েছে—দয়া করে আবার চেষ্টা করুন।';
        setLastError(msg);
        toast.error(msg);
        return null;
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleOpenPrivatePage = async () => {
    if (!hasSavedConfig || isSlugDirty) {
      const saved = await handleSaveConfig();
      if (saved) {
        onOpenPublicPortfolio(saved);
      }
      return;
    }
    onOpenPublicPortfolio(savedSlug || normalizedDisplaySlug);
  };

  const handleRotateSlug = () => {
    const next = generateSecretSlug('studio');
    setConfig((prev) => ({ ...prev, id: next, secretSlug: next }));
    toast.info('নতুন গোপন লিংক তৈরি হয়েছে — কার্যকর করতে Save চাপুন।');
  };

  const handleLoadStarterDemos = async () => {
    if (seedingSamples) return;
    if (!isFirebaseAdminUser()) {
      toast.error('ডেমো আপলোড করতে আগে Google দিয়ে Sign In করুন।');
      window.dispatchEvent(new CustomEvent('app:firebase-auth-required'));
      return;
    }

    setSeedingSamples(true);
    setLastError(null);
    try {
      // Ensure showcase config is active as well if never saved yet
      if (!hasSavedConfig) {
        const cfgRes = await savePortfolioConfigAsync(config, undefined, config.requirePin ? accessPinInput : '');
        if (cfgRes.ok) {
          setConfig(cfgRes.config);
          setSavedSlug(cfgRes.config.secretSlug);
          setHasSavedConfig(true);
        } else if (cfgRes.message) {
          setLastError(cfgRes.message);
        }
      }

      const samples = getStarterSampleProjects();
      const existingTemplates = new Set(
        projects.map((p) => p.builtInTemplate).filter(Boolean)
      );
      let addedCount = 0;
      let firstFailureMsg: string | undefined;

      for (const sample of samples) {
        if (sample.builtInTemplate && existingTemplates.has(sample.builtInTemplate)) {
          continue;
        }
        const res = await savePortfolioProjectAsync(sample);
        if (res.ok) {
          addedCount += 1;
        } else if (!firstFailureMsg && res.message) {
          firstFailureMsg = res.message;
        }
      }

      await loadState();
      if (addedCount > 0) {
        toast.success(`✅ ${addedCount}টি ইন্টার‍্যাক্টিভ ডেমো ওয়েবসাইট যুক্ত হয়েছে!`);
      } else if (firstFailureMsg) {
        setLastError(firstFailureMsg);
        toast.error(firstFailureMsg);
      } else {
        toast.info('সবগুলো রেডি-মেড ইন্টার‍্যাক্টিভ ডেমো আগে থেকেই যুক্ত আছে।');
      }
    } finally {
      setSeedingSamples(false);
    }
  };

  const resetProjectForm = () => {
    setEditingId(null);
    setProjTitle('');
    setProjCategory('E-Commerce');
    setProjSourceMode('external');
    setProjTemplateKey('ecommerce');
    setProjLiveUrl('');
    setProjTagline('');
    setProjDescription('');
    setProjTechStack('React · Tailwind CSS · Responsive');
    setProjDeliveryTime('3-5 Days');
    setProjHighlightsText('');
    setProjImageUrl('');
    setProjFeatured(false);
    setProjStatus('published');
    setShowMediaPicker(false);
  };

  const openAddModal = () => {
    resetProjectForm();
    setIsModalOpen(true);
  };

  const openEditModal = (item: PortfolioProject) => {
    setEditingId(item.id);
    setProjTitle(item.title);
    setProjCategory(item.category || 'E-Commerce');
    const isTpl = Boolean(item.builtInTemplate || item.liveUrl?.startsWith('template://'));
    setProjSourceMode(isTpl ? 'template' : 'external');
    const tplKey = (item.builtInTemplate ||
      item.liveUrl?.replace('template://', '').trim() ||
      'ecommerce') as Exclude<PortfolioTemplateKey, ''>;
    setProjTemplateKey(
      ['ecommerce', 'agency', 'saas', 'editorial'].includes(tplKey) ? tplKey : 'ecommerce'
    );
    setProjLiveUrl(item.liveUrl?.startsWith('template://') ? '' : item.liveUrl || '');
    setProjTagline(item.tagline || '');
    setProjDescription(item.description || '');
    setProjTechStack(item.techStack || '');
    setProjDeliveryTime(item.deliveryTime || '');
    setProjHighlightsText((item.highlights || []).join('\n'));
    setProjImageUrl(item.imageUrl || '');
    setProjFeatured(Boolean(item.isFeatured));
    setProjStatus(item.status === 'draft' ? 'draft' : 'published');
    setShowMediaPicker(false);
    setIsModalOpen(true);
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const result = await compressAndUploadGalleryImage(file, { preferWebp: true });
      setProjImageUrl(result.url);
      toast.success('Demo preview image uploaded!');
    } catch (err: any) {
      toast.error(err?.message || 'ছবি আপলোড করতে সমস্যা হয়েছে।');
    } finally {
      setUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProject) return;

    if (!isFirebaseAdminUser()) {
      toast.error('লাইভ সার্ভারে সেভ করতে আগে Google দিয়ে Sign In করুন।');
      window.dispatchEvent(new CustomEvent('app:firebase-auth-required'));
      return;
    }

    if (!projTitle.trim()) {
      toast.error('অনুগ্রহ করে ডেমো ওয়েবসাইটের একটি নাম (Title) দিন।');
      return;
    }

    if (projSourceMode === 'external') {
      if (!/^https?:\/\/.+/i.test(projLiveUrl.trim())) {
        toast.error('অনুগ্রহ করে https:// দিয়ে শুরু হওয়া সঠিক ওয়েবসাইট লিংক দিন।');
        return;
      }
    }

    const highlights = projHighlightsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 8);

    const existing = editingId ? projects.find((p) => p.id === editingId) : undefined;
    const effectiveTemplate: PortfolioTemplateKey =
      projSourceMode === 'template' ? projTemplateKey : '';
    const effectiveLiveUrl =
      projSourceMode === 'template' ? `template://${projTemplateKey}` : projLiveUrl.trim();
    const effectiveImage =
      projImageUrl.trim() ||
      (effectiveTemplate ? TEMPLATE_PREVIEW_IMAGES[effectiveTemplate] : '');

    setSavingProject(true);
    try {
      // Auto-save showcase config if first time adding a demo
      if (!hasSavedConfig) {
        const cfgRes = await savePortfolioConfigAsync(config, undefined, config.requirePin ? accessPinInput : '');
        if (cfgRes.ok) {
          setConfig(cfgRes.config);
          setSavedSlug(cfgRes.config.secretSlug);
          setHasSavedConfig(true);
        }
      }

      const res = await savePortfolioProjectAsync({
        id: editingId || undefined,
        title: projTitle.trim(),
        category: projCategory.trim() || 'Website',
        tagline: projTagline.trim(),
        description: projDescription.trim(),
        liveUrl: effectiveLiveUrl,
        builtInTemplate: effectiveTemplate,
        imageUrl: effectiveImage,
        techStack: projTechStack.trim(),
        deliveryTime: projDeliveryTime.trim(),
        highlights,
        isFeatured: projFeatured,
        status: projStatus,
        clicks: existing?.clicks || 0,
        sortOrder: existing?.sortOrder ?? projects.length + 1,
        createdAt: existing?.createdAt,
      });

      if (res.ok) {
        toast.success(editingId ? 'ডেমো আপডেট হয়েছে!' : 'নতুন ডেমো ওয়েবসাইট যুক্ত হয়েছে!');
        setLastError(null);
        setIsModalOpen(false);
        resetProjectForm();
        await loadState();
      } else {
        const msg = res.message || 'সেভ করতে সমস্যা হয়েছে—আবার চেষ্টা করুন।';
        setLastError(msg);
        toast.error(msg);
      }
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (id: string) => {
    const res = await deletePortfolioProjectAsync(id);
    if (res.ok) {
      toast.success('ডেমোটি ডিলিট করা হয়েছে।');
      setLastError(null);
      setConfirmDeleteId(null);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } else {
      const msg = res.message || 'ডিলিট করা যায়নি।';
      setLastError(msg);
      toast.error(msg);
    }
  };

  const mediaLibraryImages = db.getMedia().filter((m) => m.type === 'image');

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="w-7 h-7 animate-spin text-sky-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      {/* Auth Missing Alert */}
      {authMissing && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold text-amber-950">
                Google Cloud অ্যাডমিন সেশন সংযুক্ত নেই
              </p>
              <p className="text-xs text-amber-800 mt-0.5 leading-relaxed">
                Incognito বা নতুন ব্রাউজারে সেভ করা লিংক ও ডেমো লোড/সেভ করতে আগে আপনার অ্যাডমিন Google অ্যাকাউন্ট দিয়ে Sign In করুন।
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('app:firebase-auth-required'))}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
            >
              Sign in with Google
            </button>
            <button
              type="button"
              onClick={() => loadState()}
              className="px-3 py-2 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Persistent Error Banner */}
      {lastError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <p className="text-xs font-semibold text-red-900 leading-relaxed">{lastError}</p>
          </div>
          <button
            type="button"
            onClick={() => setLastError(null)}
            className="p-1 rounded-lg text-red-600 hover:bg-red-100 cursor-pointer"
            aria-label="Dismiss error"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Top Banner: Secret Share Link & Quick Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 md:p-6 shadow-xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-slate-950 text-white flex items-center justify-center shrink-0">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900">
                  Private Demo Portfolio (Fiverr Showcase)
                </h1>
                <span
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                    !hasSavedConfig || isSlugDirty
                      ? 'bg-amber-100 text-amber-800'
                      : config.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {!hasSavedConfig
                    ? 'Draft (Not Saved Yet)'
                    : isSlugDirty
                    ? 'Unsaved Link Change'
                    : config.isActive
                    ? 'Private Link Active'
                    : 'Paused (404)'}
                </span>
              </div>
              <p className="text-xs md:text-sm text-slate-600 mt-1 leading-relaxed">
                এই পেজটি সম্পূর্ণ আলাদা হেডার ও ফুটারসহ তৈরি। মেইন নিউজ সাইট বা Google সার্চে কোথাও এটি দেখা যাবে না — শুধু আপনার গোপন লিংক বা পিন দিয়ে ক্লায়েন্টরা দেখতে পারবে।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSaveConfig()}
              disabled={savingConfig}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs cursor-pointer"
            >
              {savingConfig ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{hasSavedConfig ? 'Save Changes' : 'Save & Activate Link'}</span>
            </button>

            <button
              type="button"
              onClick={handleOpenPrivatePage}
              disabled={savingConfig}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open Private Page</span>
            </button>
          </div>
        </div>

        {/* Secret URL Share Box */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              <Shield className="w-3.5 h-3.5 text-emerald-600" />
              <span>Your Secret Fiverr Portfolio Link (Unlisted · Noindex)</span>
            </div>
            <p className="text-xs sm:text-sm font-mono font-semibold text-slate-900 break-all">
              {secretShareUrl}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {(isSlugDirty || !hasSavedConfig) && (
              <button
                type="button"
                onClick={() => handleSaveConfig()}
                disabled={savingConfig}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{hasSavedConfig ? 'Save Slug' : 'Activate Link'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopySecretUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUrl ? 'Copied' : 'Copy Link'}</span>
            </button>
            <button
              type="button"
              onClick={handleRotateSlug}
              title="Generate a fresh random secret URL"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New Secret Slug</span>
            </button>
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex items-center gap-2 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setActiveTab('demos')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'demos'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Demo Websites ({projects.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
              activeTab === 'settings'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Header, Footer & Privacy Settings
          </button>
        </div>
      </div>

      {/* TAB 1: DEMO WEBSITES */}
      {activeTab === 'demos' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Your Showcase Demo Websites
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                আপনি আপনার নিজের লাইভ ওয়েবসাইট লিংক যোগ করতে পারবেন অথবা বিল্ট-ইন ইন্টার‍্যাক্টিভ ডেমো টেমপ্লেট ব্যবহার করতে পারবেন।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleLoadStarterDemos}
                disabled={seedingSamples}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {seedingSamples ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Load 4 Ready-Made Interactive Demos</span>
              </button>

              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Demo Website</span>
              </button>
            </div>
          </div>

          {projects.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
                <Layers className="w-6 h-6" />
              </div>
              <div className="max-w-md mx-auto space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">
                  এখনো কোনো ডেমো ওয়েবসাইট যুক্ত করা হয়নি
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  আপনার ফাইবার ক্লায়েন্টদের দেখানোর জন্য নিজের ওয়েবসাইট লিংক দিন অথবা ১ ক্লিকে ৪টি রেডিমেড ইন্টার‍্যাক্টিভ ডেমো লোড করুন।
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleLoadStarterDemos}
                  disabled={seedingSamples}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Load 4 Ready-Made Demos</span>
                </button>
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Custom Link</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {projects.map((proj) => {
                const thumb = resolvePortfolioImage(proj);
                const isTpl = Boolean(proj.builtInTemplate || proj.liveUrl?.startsWith('template://'));

                return (
                  <div
                    key={proj.id}
                    className="bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between shadow-2xs"
                  >
                    <div>
                      <div className="aspect-[16/10] bg-slate-100 relative overflow-hidden">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={proj.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-slate-900 text-slate-400">
                            <Globe className="w-8 h-8" />
                          </div>
                        )}
                        <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              proj.status === 'published'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-700 text-white'
                            }`}
                          >
                            {proj.status === 'published' ? 'Published' : 'Draft'}
                          </span>
                          {proj.isFeatured && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500 text-white">
                              Featured Hero
                            </span>
                          )}
                          {isTpl && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-600 text-white">
                              Interactive Template
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                          <span>{proj.category}</span>
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <MousePointerClick className="w-3 h-3" />
                            {proj.clicks || 0} opens
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-slate-900 line-clamp-1">
                          {proj.title}
                        </h3>
                        {(proj.tagline || proj.description) && (
                          <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                            {proj.tagline || proj.description}
                          </p>
                        )}
                        <p className="text-[11px] font-mono text-slate-400 truncate">
                          {proj.liveUrl}
                        </p>
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(proj)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      {confirmDeleteId === proj.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteProject(proj.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-600 text-xs font-semibold cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(proj.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: HEADER, FOOTER & PRIVACY SETTINGS */}
      {activeTab === 'settings' && (
        <form
          onSubmit={(e) => handleSaveConfig(e)}
          className="bg-white border border-slate-200 rounded-2xl p-5 md:p-7 space-y-6 shadow-xs"
        >
          <div className="border-b border-slate-200 pb-4">
            <h2 className="text-base font-bold text-slate-900">
              Standalone Header, Footer & Access Privacy
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              এখানে যা লিখবেন, শুধু আপনার গোপন পোর্টফোলিও পেজেই দেখাবে — Alif News 24-এর কোনো নাম, হেডার বা ফুটার সেখানে থাকবে না।
            </p>
          </div>

          {/* Privacy & Secret Slug */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Secret URL Slug (`/p/your-secret-slug`)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={config.secretSlug}
                  onChange={(e) => {
                    const val = e.target.value;
                    // If user pastes a full /p/... URL, immediately extract just the slug
                    const nextSlug =
                      val.includes('/p/') || /^https?:\/\//i.test(val)
                        ? extractSlugFromInput(val)
                        : val.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
                    setConfig((prev) => ({
                      ...prev,
                      secretSlug: nextSlug,
                    }));
                  }}
                  onBlur={() => {
                    const clean = extractSlugFromInput(config.secretSlug);
                    if (clean) {
                      setConfig((prev) => ({ ...prev, secretSlug: clean }));
                    }
                  }}
                  placeholder="my-fiverr-demos"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="button"
                  onClick={handleRotateSlug}
                  className="px-3 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 shrink-0 cursor-pointer"
                >
                  Randomize
                </button>
              </div>
              <p className="text-[11px] text-slate-600 mt-1.5 font-mono break-all">
                New Link: {secretShareUrl}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                যে কোনো নাম লিখুন (যেমন <span className="font-mono">alif-demos</span>) বা পুরো URL পেস্ট করুন — সেভ করার পর শুধু নতুন লিংকটিই কাজ করবে (আগেরটি 404 দেখাবে)।
              </p>
            </div>

            <div className="flex flex-col justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-slate-900">Showcase Visibility</p>
                  <p className="text-[11px] text-slate-500">
                    বন্ধ (Pause) করে রাখলে কেউ লিংকে ক্লিক করলেও 404 দেখাবে।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setConfig((prev) => ({ ...prev, isActive: !prev.isActive }))}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    config.isActive
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-300 text-slate-800'
                  }`}
                >
                  {config.isActive ? 'Active' : 'Paused'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  {config.requirePin ? (
                    <Lock className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Unlock className="w-4 h-4 text-slate-400" />
                  )}
                  <div>
                    <p className="text-xs font-bold text-slate-900">Optional Access PIN Lock</p>
                    <p className="text-[11px] text-slate-500">
                      চাইলে পাসওয়ার্ড / পিন ছাড়া পেজ খুলবে না।
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.requirePin}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, requirePin: e.target.checked }))
                  }
                  className="w-4 h-4 accent-sky-600 cursor-pointer"
                />
              </div>

              {config.requirePin && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type={showPinText ? 'text' : 'password'}
                    value={accessPinInput}
                    onChange={(e) => setAccessPinInput(e.target.value)}
                    placeholder="e.g. 2026 or fiverr99"
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPinText(!showPinText)}
                    className="p-2 rounded-lg border border-slate-300 bg-white text-slate-600 cursor-pointer"
                  >
                    {showPinText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Independent Header & Hero Branding */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Standalone Header Brand Name
              </label>
              <input
                type="text"
                value={config.brandName}
                onChange={(e) => setConfig((prev) => ({ ...prev, brandName: e.target.value }))}
                placeholder="e.g. Alif Web Studio"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Studio Subtitle / Niche Tagline
              </label>
              <input
                type="text"
                value={config.brandSubtitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, brandSubtitle: e.target.value }))}
                placeholder="Custom Websites, Storefronts & Web Applications"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Hero Headline
              </label>
              <input
                type="text"
                value={config.heroTitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, heroTitle: e.target.value }))}
                placeholder="Selected Live Website Demos & Client Work"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Hero Description
              </label>
              <textarea
                rows={3}
                value={config.heroDescription}
                onChange={(e) => setConfig((prev) => ({ ...prev, heroDescription: e.target.value }))}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          {/* Fiverr CTA & Independent Footer */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-200">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Your Fiverr Gig / Profile URL
              </label>
              <input
                type="url"
                value={config.fiverrUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, fiverrUrl: e.target.value }))}
                placeholder="https://www.fiverr.com/your-username/your-gig"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Header CTA Button Label
              </label>
              <input
                type="text"
                value={config.ctaLabel}
                onChange={(e) => setConfig((prev) => ({ ...prev, ctaLabel: e.target.value }))}
                placeholder="Order on Fiverr"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Direct Contact Email (Optional)
              </label>
              <input
                type="email"
                value={config.contactEmail}
                onChange={(e) => setConfig((prev) => ({ ...prev, contactEmail: e.target.value }))}
                placeholder="studio@example.com"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                WhatsApp / Direct Chat URL (Optional)
              </label>
              <input
                type="url"
                value={config.contactUrl}
                onChange={(e) => setConfig((prev) => ({ ...prev, contactUrl: e.target.value }))}
                placeholder="https://wa.me/..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Standalone Footer Text
              </label>
              <input
                type="text"
                value={config.footerText}
                onChange={(e) => setConfig((prev) => ({ ...prev, footerText: e.target.value }))}
                placeholder="Private Client Showcase · Prepared exclusively for prospective Fiverr clients."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingConfig}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
            >
              {savingConfig ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>Save Header, Footer & Privacy Settings</span>
            </button>
          </div>
        </form>
      )}

      {/* ADD / EDIT DEMO MODAL */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between z-10">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Edit Demo Website' : 'Add Demo Website'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProject} className="p-6 space-y-5">
              {/* Source Switcher: External Link vs Built-in Template */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  Demo Website Source
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setProjSourceMode('external')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      projSourceMode === 'external'
                        ? 'border-sky-600 bg-sky-50 text-sky-950'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <p className="text-xs font-bold">External Live Website Link</p>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      আপনার নিজের বানানো ওয়েবসাইটের URL দিন
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setProjSourceMode('template')}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                      projSourceMode === 'template'
                        ? 'border-indigo-600 bg-indigo-50 text-indigo-950'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                    }`}
                  >
                    <p className="text-xs font-bold">Built-in Interactive Demo</p>
                    <p className="text-[11px] opacity-80 mt-0.5">
                      রেডিমেড ইন্টার‍্যাক্টিভ ডেমো টেমপ্লেট ব্যবহার করুন
                    </p>
                  </button>
                </div>
              </div>

              {projSourceMode === 'external' ? (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Live Demo Website URL *
                  </label>
                  <input
                    type="url"
                    required
                    value={projLiveUrl}
                    onChange={(e) => setProjLiveUrl(e.target.value)}
                    placeholder="https://my-demo-site.vercel.app"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Select Built-in Interactive Template *
                  </label>
                  <select
                    value={projTemplateKey}
                    onChange={(e) => {
                      const val = e.target.value as Exclude<PortfolioTemplateKey, ''>;
                      setProjTemplateKey(val);
                    }}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {TEMPLATE_OPTIONS.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label} — {t.desc}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Project Title *
                  </label>
                  <input
                    type="text"
                    required
                    value={projTitle}
                    onChange={(e) => setProjTitle(e.target.value)}
                    placeholder="e.g. Modern Fashion E-Commerce Store"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Category
                  </label>
                  <select
                    value={projCategory}
                    onChange={(e) => setProjCategory(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl bg-white"
                  >
                    {DEMO_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Short Tagline (Shown on Card)
                </label>
                <input
                  type="text"
                  value={projTagline}
                  onChange={(e) => setProjTagline(e.target.value)}
                  placeholder="Fast responsive storefront with cart drawer and instant filtering."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Full Project Overview (Shown in Details Modal)
                </label>
                <textarea
                  rows={3}
                  value={projDescription}
                  onChange={(e) => setProjDescription(e.target.value)}
                  placeholder="Explain what this website includes, conversion features, and mobile responsiveness..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Tech Stack
                  </label>
                  <input
                    type="text"
                    value={projTechStack}
                    onChange={(e) => setProjTechStack(e.target.value)}
                    placeholder="React · Tailwind CSS · Firebase"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Delivery Timeframe
                  </label>
                  <input
                    type="text"
                    value={projDeliveryTime}
                    onChange={(e) => setProjDeliveryTime(e.target.value)}
                    placeholder="e.g. 4 Days"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Key Features (One per line, max 8)
                </label>
                <textarea
                  rows={3}
                  value={projHighlightsText}
                  onChange={(e) => setProjHighlightsText(e.target.value)}
                  placeholder={'Mobile responsive design\nAdmin panel included\nFast page speed & SEO metadata'}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl"
                />
              </div>

              {/* Screenshot / Preview Image */}
              <div className="space-y-2.5 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <label className="block text-xs font-bold text-slate-700">
                  Demo Screenshot / Preview Image
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleUploadImage}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    {uploadingImg ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    <span>Upload Screenshot</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMediaPicker(!showMediaPicker)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Pick from Media Library</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={projImageUrl}
                  onChange={(e) => setProjImageUrl(e.target.value)}
                  placeholder="Or paste screenshot image URL (leave blank to auto-use template visual)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                />
                {(projImageUrl || (projSourceMode === 'template' && TEMPLATE_PREVIEW_IMAGES[projTemplateKey])) && (
                  <img
                    src={projImageUrl || TEMPLATE_PREVIEW_IMAGES[projTemplateKey]}
                    alt="Preview"
                    className="w-40 h-24 object-cover rounded-lg border border-slate-200"
                  />
                )}
                {showMediaPicker && mediaLibraryImages.length > 0 && (
                  <div className="grid grid-cols-4 gap-2 pt-2 max-h-40 overflow-y-auto">
                    {mediaLibraryImages.slice(0, 12).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setProjImageUrl(m.url);
                          setShowMediaPicker(false);
                        }}
                        className="aspect-video rounded-lg overflow-hidden border border-slate-300 hover:border-sky-600 cursor-pointer"
                      >
                        <img src={m.url} alt={m.name} className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={projFeatured}
                    onChange={(e) => setProjFeatured(e.target.checked)}
                    className="w-4 h-4 accent-sky-600"
                  />
                  <span>Feature in Hero Section</span>
                </label>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700">Status:</span>
                  <select
                    value={projStatus}
                    onChange={(e) => setProjStatus(e.target.value as 'published' | 'draft')}
                    className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="published">Published (Visible on Private Link)</option>
                    <option value="draft">Draft (Hidden)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProject}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {savingProject ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>{editingId ? 'Save Changes' : 'Add Demo Website'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
