import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowUpRight,
  Eye,
  Lock,
  Mail,
  X,
  Check,
  Layers,
  ExternalLink,
} from 'lucide-react';
import {
  PortfolioConfig,
  PortfolioProject,
  PortfolioTemplateKey,
} from '../../types';
import {
  fetchShowcaseConfigBySlug,
  fetchPublishedPortfolioProjects,
  hashAccessPin,
  incrementPortfolioClickRemote,
  resolvePortfolioImage,
} from '../../services/portfolioService';
import { BuiltInDemoPreview } from './BuiltInDemoPreview';

interface PortfolioShowcaseViewProps {
  secretSlug: string;
  initialTemplate?: string;
}

export const PortfolioShowcaseView: React.FC<PortfolioShowcaseViewProps> = ({
  secretSlug,
  initialTemplate,
}) => {
  const [status, setStatus] = useState<'loading' | 'not_found' | 'pin_locked' | 'ready'>('loading');
  const [config, setConfig] = useState<PortfolioConfig | null>(null);
  const [projects, setProjects] = useState<PortfolioProject[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [detailProject, setDetailProject] = useState<PortfolioProject | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<Exclude<PortfolioTemplateKey, ''> | null>(() => {
    if (
      initialTemplate &&
      ['ecommerce', 'agency', 'saas', 'editorial'].includes(initialTemplate.toLowerCase())
    ) {
      return initialTemplate.toLowerCase() as Exclude<PortfolioTemplateKey, ''>;
    }
    return null;
  });

  // Optional PIN state
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [checkingPin, setCheckingPin] = useState(false);

  // Isolate head metadata and suppress AdSense / News SEO while viewing the private showcase
  useEffect(() => {
    if (typeof document === 'undefined') return;

    // Ensure noindex, nofollow is always enforced
    let robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.name = 'robots';
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.content = 'noindex, nofollow';

    // Remove canonical link so private showcase never points to news domain canonical
    const canonical = document.querySelector('link[rel="canonical"]');
    if (canonical) canonical.remove();

    // Prevent news Auto-Ads script from initializing ads on the private client showcase
    const adScripts = document.querySelectorAll('script[data-alif-adsense="true"], ins.adsbygoogle');
    adScripts.forEach((el) => el.remove());
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadShowcase = async () => {
      setStatus('loading');
      try {
        const cfg = await fetchShowcaseConfigBySlug(secretSlug);
        if (cancelled) return;
        if (!cfg) {
          document.title = '404 Not Found';
          setStatus('not_found');
          return;
        }

        setConfig(cfg);
        document.title = `${cfg.brandName} — Live Website Demos`;

        // Check if PIN gate is enabled and not already unlocked in this session
        const sessionKey = `alif_showcase_unlocked_${cfg.secretSlug}`;
        const alreadyUnlocked =
          !cfg.requirePin ||
          !cfg.pinHash ||
          (typeof window !== 'undefined' &&
            window.sessionStorage?.getItem(sessionKey) === cfg.pinHash);

        if (!alreadyUnlocked) {
          setStatus('pin_locked');
          return;
        }

        const list = await fetchPublishedPortfolioProjects();
        if (cancelled) return;
        setProjects(list);
        setStatus('ready');
      } catch {
        if (!cancelled) {
          document.title = '404 Not Found';
          setStatus('not_found');
        }
      }
    };

    loadShowcase();
    return () => {
      cancelled = true;
    };
  }, [secretSlug]);

  // ESC key closes lightbox modal
  useEffect(() => {
    if (!detailProject) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailProject(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailProject]);

  const categories = useMemo(() => {
    const unique = Array.from(new Set(projects.map((p) => p.category).filter(Boolean)));
    return ['All', ...unique];
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (selectedCategory === 'All') return projects;
    return projects.filter((p) => p.category === selectedCategory);
  }, [projects, selectedCategory]);

  const featuredLead = useMemo(() => {
    return projects.find((p) => p.isFeatured) || projects[0] || null;
  }, [projects]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || checkingPin) return;
    setCheckingPin(true);
    setPinError('');
    try {
      const hashed = await hashAccessPin(pinInput);
      if (hashed && hashed === config.pinHash) {
        try {
          window.sessionStorage?.setItem(`alif_showcase_unlocked_${config.secretSlug}`, config.pinHash);
        } catch {
          // Ignore storage error
        }
        const list = await fetchPublishedPortfolioProjects();
        setProjects(list);
        setStatus('ready');
      } else {
        setPinError('Incorrect access code. Please check the code provided in chat.');
      }
    } finally {
      setCheckingPin(false);
    }
  };

  const handleOpenDemo = (proj: PortfolioProject) => {
    incrementPortfolioClickRemote(proj.id).catch(() => {});
    const tplFromUrl = proj.liveUrl?.startsWith('template://')
      ? (proj.liveUrl.replace('template://', '').trim() as PortfolioTemplateKey)
      : '';
    const resolvedTpl = (proj.builtInTemplate || tplFromUrl) as PortfolioTemplateKey;

    if (resolvedTpl && ['ecommerce', 'agency', 'saas', 'editorial'].includes(resolvedTpl)) {
      setActiveTemplate(resolvedTpl as Exclude<PortfolioTemplateKey, ''>);
      return;
    }

    if (proj.liveUrl && /^https?:\/\//i.test(proj.liveUrl)) {
      window.open(proj.liveUrl, '_blank', 'noopener,noreferrer');
    }
  };

  // Loading state
  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-[#FAF9F7] text-slate-900 font-['Plus_Jakarta_Sans',sans-serif] flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-4">
          <div className="h-3 w-28 bg-slate-200 rounded animate-pulse" />
          <div className="h-8 w-3/4 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-full bg-slate-200/80 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  // Strictly neutral 404 screen when slug is invalid or disabled (zero information leak)
  if (status === 'not_found' || !config) {
    return (
      <div className="min-h-screen bg-white text-slate-900 font-['Plus_Jakarta_Sans',sans-serif] flex items-center justify-center p-6">
        <div className="max-w-md w-full text-center space-y-3">
          <p className="text-sm font-medium text-slate-500 tabular-nums">404</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-950">Page Not Found</h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            The requested URL is unavailable or has expired. Please request an updated link from the sender.
          </p>
        </div>
      </div>
    );
  }

  // Optional client access PIN lock screen
  if (status === 'pin_locked') {
    return (
      <div className="min-h-screen bg-[#FAF9F7] text-slate-900 font-['Plus_Jakarta_Sans',sans-serif] flex flex-col justify-between">
        <header className="px-6 md:px-12 py-5 border-b border-slate-200 bg-white">
          <span className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap">
            {config.brandName}
          </span>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handlePinSubmit}
            className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl p-8 space-y-5"
          >
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-900 flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-950">
                Client Portfolio Access
              </h1>
              <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                Enter the access code shared with you to view live website demos.
              </p>
            </div>
            <div>
              <label htmlFor="client-pin" className="block text-xs font-medium text-slate-700 mb-1.5">
                Access Code
              </label>
              <input
                id="client-pin"
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Enter access code"
                autoFocus
                required
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
              {pinError && <p className="text-xs text-red-600 mt-2">{pinError}</p>}
            </div>
            <button
              type="submit"
              disabled={checkingPin}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {checkingPin ? 'Verifying...' : 'Unlock Demos'}
            </button>
          </form>
        </main>

        <footer className="px-6 md:px-12 py-6 border-t border-slate-200 text-xs text-slate-500">
          {config.brandName}
        </footer>
      </div>
    );
  }

  const primaryActionHref = config.fiverrUrl || config.contactUrl || '#contact';
  const isPrimaryExternal = Boolean(config.fiverrUrl || config.contactUrl);

  return (
    <div id="top" className="min-h-screen bg-[#FAF9F7] text-slate-900 font-['Plus_Jakarta_Sans',sans-serif] flex flex-col">
      {/* Standalone Portfolio Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#FAF9F7]/95 backdrop-blur-xs border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-6 md:px-10 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#top"
            className="text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            {config.brandName}
          </a>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#demos"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Selected Demos
            </a>
            <a
              href="#capabilities"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#process"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Workflow
            </a>
            <a
              href="#contact"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Contact
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <a
              href={primaryActionHref}
              target={isPrimaryExternal ? '_blank' : undefined}
              rel={isPrimaryExternal ? 'noopener noreferrer' : undefined}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>{config.ctaLabel || 'Order on Fiverr'}</span>
              {isPrimaryExternal && <ArrowUpRight className="w-3.5 h-3.5" />}
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Split-Screen Editorial Portfolio Hero */}
        <section className="max-w-7xl mx-auto px-6 md:px-10 pt-10 pb-12 md:pt-14 md:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              {config.brandSubtitle && (
                <p className="text-sm font-medium text-blue-700 mb-3">
                  {config.brandSubtitle}
                </p>
              )}
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-950 leading-[1.12] [text-wrap:balance] max-w-xl">
                {config.heroTitle || 'Selected Live Website Demos & Client Work'}
              </h1>
              {config.heroDescription && (
                <p className="text-base text-slate-600 leading-relaxed mt-5 max-w-xl">
                  {config.heroDescription}
                </p>
              )}
              <div className="mt-7 flex flex-wrap items-center gap-4">
                <a
                  href="#demos"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Explore Live Demos</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <a
                  href="#contact"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Discuss Your Project</span>
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              {featuredLead ? (
                <div
                  onClick={() => handleOpenDemo(featuredLead)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleOpenDemo(featuredLead);
                    }
                  }}
                  className="group relative h-full min-h-[280px] lg:min-h-[380px] rounded-2xl overflow-hidden bg-slate-200 border border-slate-200 cursor-pointer"
                >
                  {resolvePortfolioImage(featuredLead) ? (
                    <img
                      src={resolvePortfolioImage(featuredLead)}
                      alt={featuredLead.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-slate-900 text-white">
                      <Layers className="w-10 h-10 text-slate-400 mb-3" />
                      <p className="text-lg font-semibold text-center">{featuredLead.title}</p>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent flex flex-col justify-end p-6">
                    <div className="text-xs text-slate-200 flex items-center gap-2 mb-1">
                      <span>Featured Build</span>
                      <span aria-hidden="true">·</span>
                      <span>{featuredLead.category}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-lg font-bold text-white truncate">{featuredLead.title}</p>
                      <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white text-slate-950 text-xs font-semibold shrink-0 whitespace-nowrap">
                        <span>Live Demo</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="h-full min-h-[300px] rounded-2xl border border-slate-200 bg-white flex flex-col items-center justify-center p-8 text-center">
                  <Layers className="w-9 h-9 text-slate-400 mb-3" />
                  <p className="text-base font-semibold text-slate-900">Portfolio Showcase Ready</p>
                  <p className="text-sm text-slate-500 mt-1 max-w-xs">
                    Add published website demos from the Admin Panel to populate this showcase.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Full-width 4-Column Proof Strip */}
          <div className="mt-10 pt-8 border-t border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-6">
            <div>
              <p className="text-2xl font-bold text-slate-950 tabular-nums">
                {projects.length > 0 ? `${projects.length}` : '0'}
              </p>
              <p className="text-xs text-slate-500 mt-1">Active Live Demos</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-950 tabular-nums">100%</p>
              <p className="text-xs text-slate-500 mt-1">Mobile & Desktop Responsive</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-950 tabular-nums">3–5 Days</p>
              <p className="text-xs text-slate-500 mt-1">Typical Turnaround Window</p>
            </div>
            <div>
              <p className="text-2xl font-bold text-slate-950 tabular-nums">SEO Ready</p>
              <p className="text-xs text-slate-500 mt-1">Clean Architecture & Metadata</p>
            </div>
          </div>
        </section>

        {/* Selected Demo Websites Grid */}
        <section id="demos" className="border-t border-slate-200 bg-white py-14 md:py-16">
          <div className="max-w-7xl mx-auto px-6 md:px-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div>
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-950">
                  Interactive Demo Websites
                </h2>
                <p className="text-sm text-slate-600 mt-2 max-w-xl">
                  Click Live Demo to test each layout directly, or open Details to review features and delivery scope.
                </p>
              </div>

              {categories.length > 1 && (
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start md:self-auto">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedCategory === cat
                          ? 'bg-white text-slate-950 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {filteredProjects.length === 0 ? (
              <div className="py-16 text-center border border-slate-200 rounded-2xl bg-[#FAF9F7]">
                <p className="text-sm font-medium text-slate-700">
                  No published demo websites in this category yet.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-7">
                {filteredProjects.map((project, index) => {
                  const thumb = resolvePortfolioImage(project);
                  const isWideLead = index === 0 && filteredProjects.length >= 4 && selectedCategory === 'All';

                  return (
                    <article
                      key={project.id}
                      className={`bg-[#FAF9F7] border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-200 hover:-translate-y-0.5 ${
                        isWideLead ? 'md:col-span-2 lg:col-span-2' : ''
                      }`}
                    >
                      <div>
                        <div
                          onClick={() => setDetailProject(project)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setDetailProject(project);
                            }
                          }}
                          className={`relative overflow-hidden bg-slate-200 cursor-pointer ${
                            isWideLead ? 'aspect-[16/9]' : 'aspect-[4/3]'
                          }`}
                        >
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={project.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-slate-900 text-slate-100">
                              <Layers className="w-8 h-8 text-slate-400 mb-2" />
                              <span className="text-sm font-semibold text-center">{project.title}</span>
                            </div>
                          )}
                        </div>

                        <div className="p-6">
                          {/* Quiet unboxed metadata separated by · */}
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-2">
                            <span>{project.category}</span>
                            {project.techStack && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{project.techStack}</span>
                              </>
                            )}
                            {project.deliveryTime && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{project.deliveryTime}</span>
                              </>
                            )}
                          </div>

                          <h3 className="text-lg font-bold tracking-tight text-slate-950">
                            {project.title}
                          </h3>
                          {(project.tagline || project.description) && (
                            <p className="text-sm text-slate-600 mt-2 leading-relaxed line-clamp-2">
                              {project.tagline || project.description}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="px-6 pb-6 pt-3 border-t border-slate-200/80 flex items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => handleOpenDemo(project)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Live Demo</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDetailProject(project)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Details</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Capabilities & Workflow Section */}
        <section id="capabilities" className="border-t border-slate-200 bg-[#FAF9F7] py-14 md:py-16">
          <div className="max-w-7xl mx-auto px-6 md:px-10">
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 mb-8">
              What Every Custom Build Includes
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h3 className="text-base font-bold text-slate-950">
                  01. Tailored Design & Responsive Layout
                </h3>
                <p className="text-sm text-slate-600 mt-2.5 leading-relaxed">
                  Clean modern typography and responsive breakpoints tested across mobile phones, tablets, and wide desktop screens.
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h3 className="text-base font-bold text-slate-950">
                  02. Admin Control & Live Database
                </h3>
                <p className="text-sm text-slate-600 mt-2.5 leading-relaxed">
                  Manage pages, products, articles, or portfolio entries effortlessly from a dedicated cloud-synced dashboard.
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h3 className="text-base font-bold text-slate-950">
                  03. Production Deployment & SEO Ready
                </h3>
                <p className="text-sm text-slate-600 mt-2.5 leading-relaxed">
                  Fast static bundling, structured OpenGraph social previews, sitemaps, and clean source code handover.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Simple Delivery Process */}
        <section id="process" className="border-t border-slate-200 bg-white py-14">
          <div className="max-w-7xl mx-auto px-6 md:px-10">
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 mb-8">
              Project Delivery Workflow
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-slate-200 pt-8">
              <div>
                <p className="text-xs font-semibold text-blue-700 tabular-nums">Step 01</p>
                <h3 className="text-base font-bold text-slate-950 mt-1">Select a Style & Share Goals</h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Pick any demo above as a starting direction and share your brand logo, colors, and content requirements.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-700 tabular-nums">Step 02</p>
                <h3 className="text-base font-bold text-slate-950 mt-1">Interactive Staging Preview</h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Review your live staging link during development and request refinements before final approval.
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-700 tabular-nums">Step 03</p>
                <h3 className="text-base font-bold text-slate-950 mt-1">Domain Launch & Handover</h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Complete deployment to your domain or hosting account with full source code and setup walkthrough.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Standalone Contact / Order CTA */}
        <section id="contact" className="border-t border-slate-200 bg-[#FAF9F7] py-14">
          <div className="max-w-4xl mx-auto px-6 md:px-10 text-center">
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
              Ready to launch your custom website?
            </h2>
            <p className="text-sm text-slate-600 mt-3 max-w-xl mx-auto leading-relaxed">
              Message me directly to discuss custom features, timelines, and package options tailored to your business.
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-4">
              {config.fiverrUrl && (
                <a
                  href={config.fiverrUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>{config.ctaLabel || 'Order on Fiverr'}</span>
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              {config.contactUrl && (
                <a
                  href={config.contactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <span>Direct Message</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              )}
              {config.contactEmail && (
                <a
                  href={`mailto:${config.contactEmail}`}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Mail className="w-4 h-4" />
                  <span>{config.contactEmail}</span>
                </a>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Completely Independent Portfolio Footer (Zero News Links) */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 md:px-10 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="space-y-1">
            <p className="font-semibold text-slate-900">
              © {new Date().getFullYear()} {config.brandName}
            </p>
            {config.footerText && <p>{config.footerText}</p>}
          </div>
          <div className="flex items-center gap-6">
            <a href="#demos" className="hover:text-slate-900 transition-colors whitespace-nowrap">
              Demos
            </a>
            <a href="#capabilities" className="hover:text-slate-900 transition-colors whitespace-nowrap">
              Capabilities
            </a>
            <a href="#contact" className="hover:text-slate-900 transition-colors whitespace-nowrap">
              Contact
            </a>
          </div>
        </div>
      </footer>

      {/* Project Lightbox Modal */}
      {detailProject && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDetailProject(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-4">
              <div className="text-xs text-slate-500 flex items-center gap-2">
                <span>{detailProject.category}</span>
                {detailProject.deliveryTime && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{detailProject.deliveryTime}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailProject(null)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resolvePortfolioImage(detailProject) && (
              <div className="aspect-[16/9] bg-slate-100 border-b border-slate-200">
                <img
                  src={resolvePortfolioImage(detailProject)}
                  alt={detailProject.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-6 space-y-5">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-950">
                  {detailProject.title}
                </h2>
                {detailProject.techStack && (
                  <p className="text-xs text-slate-500 mt-1.5">{detailProject.techStack}</p>
                )}
                {detailProject.description && (
                  <p className="text-sm text-slate-700 leading-relaxed mt-3">
                    {detailProject.description}
                  </p>
                )}
              </div>

              {detailProject.highlights && detailProject.highlights.length > 0 && (
                <div className="pt-4 border-t border-slate-200">
                  <p className="text-xs font-semibold text-slate-900 mb-3">Key Features</p>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {detailProject.highlights.map((h, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                        <Check className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDetailProject(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = detailProject;
                    setDetailProject(null);
                    handleOpenDemo(target);
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  <span>Open Live Demo</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Built-in Interactive Demo Overlay */}
      {activeTemplate && (
        <BuiltInDemoPreview
          template={activeTemplate}
          brandName={config.brandName}
          fiverrUrl={config.fiverrUrl || config.contactUrl}
          ctaLabel={config.ctaLabel || 'Order Similar Site'}
          onClose={() => setActiveTemplate(null)}
        />
      )}
    </div>
  );
};
