import React, { useState } from 'react';
import {
  ArrowLeft,
  Monitor,
  Tablet,
  Smartphone,
  ShoppingBag,
  Plus,
  Minus,
  X,
  ArrowUpRight,
  Check,
  TrendingUp,
} from 'lucide-react';
import { PortfolioTemplateKey } from '../../types';
import { TEMPLATE_PREVIEW_IMAGES } from '../../services/portfolioService';

interface BuiltInDemoPreviewProps {
  template: Exclude<PortfolioTemplateKey, ''>;
  brandName: string;
  fiverrUrl?: string;
  ctaLabel?: string;
  onClose: () => void;
}

const ECOMMERCE_PRODUCTS = [
  { id: 'ec-1', name: 'Merino Knit Sweater', category: 'Apparel', price: 145, note: '100% Australian Wool' },
  { id: 'ec-2', name: 'Travertine Table Lamp', category: 'Home', price: 210, note: 'Hand-finished Stone' },
  { id: 'ec-3', name: 'Vegetable-Tanned Tote', category: 'Accessories', price: 185, note: 'Full-grain Leather' },
  { id: 'ec-4', name: 'Organic Linen Bedding', category: 'Home', price: 260, note: 'Stonewashed 4pc Set' },
  { id: 'ec-5', name: 'Ceramic Pour-Over Set', category: 'Home', price: 85, note: 'Matte Glaze Finish' },
  { id: 'ec-6', name: 'Tailored Silk Slip', category: 'Apparel', price: 195, note: 'Bias-cut Drape' },
];

export const BuiltInDemoPreview: React.FC<BuiltInDemoPreviewProps> = ({
  template,
  brandName,
  fiverrUrl,
  ctaLabel = 'Order Similar Site',
  onClose,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  // E-commerce interactive demo state
  const [ecCategory, setEcCategory] = useState('All');
  const [ecCart, setEcCart] = useState<Record<string, number>>({ 'ec-1': 1 });
  const [ecCartOpen, setEcCartOpen] = useState(false);

  // Agency interactive demo state
  const [agencyTab, setAgencyTab] = useState<'architecture' | 'commerce' | 'systems'>('architecture');
  const [agencyQuoteSent, setAgencyQuoteSent] = useState(false);

  // SaaS interactive demo state
  const [saasPeriod, setSaasPeriod] = useState<'Q3' | 'Q4'>('Q4');

  // Editorial interactive demo state
  const [edSection, setEdSection] = useState<'World' | 'Architecture' | 'Economy'>('World');

  const frameWidthClass =
    viewport === 'desktop'
      ? 'w-full'
      : viewport === 'tablet'
      ? 'w-full max-w-[780px] mx-auto border-x border-slate-200 shadow-xl'
      : 'w-full max-w-[390px] mx-auto border-x border-slate-300 shadow-2xl';

  const cartCount = Object.values(ecCart).reduce((sum, n) => sum + n, 0);
  const cartTotal = ECOMMERCE_PRODUCTS.reduce(
    (sum, item) => sum + (ecCart[item.id] || 0) * item.price,
    0
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Interactive Preview Frame Toolbar (max 52px) */}
      <div className="h-13 px-4 md:px-6 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {brandName}</span>
          </button>
          <span className="hidden sm:inline text-xs text-slate-400 truncate">
            Interactive Live Preview
          </span>
        </div>

        <div className="hidden md:flex items-center gap-1 p-1 bg-slate-800 rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            aria-label="Desktop preview"
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewport === 'desktop' ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Desktop</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport('tablet')}
            aria-label="Tablet preview"
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewport === 'tablet' ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Tablet className="w-3.5 h-3.5" />
            <span>Tablet</span>
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            aria-label="Mobile preview"
            className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewport === 'mobile' ? 'bg-white text-slate-900' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Mobile</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {fiverrUrl && (
            <a
              href={fiverrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <span>{ctaLabel}</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close live preview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Rendered Demo Site Container */}
      <div className="flex-1 overflow-y-auto bg-slate-200/90 p-0 md:p-4">
        <div className={`min-h-full bg-white text-slate-900 transition-all duration-200 ${frameWidthClass}`}>
          {template === 'ecommerce' && (
            <div className="min-h-full bg-[#FAF9F6] text-stone-900">
              <header className="px-6 py-4 border-b border-stone-200 bg-white flex items-center justify-between gap-6">
                <span className="text-lg font-serif font-bold tracking-tight whitespace-nowrap">
                  ESSENTIALS
                </span>
                <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-stone-600">
                  {['All', 'Apparel', 'Home', 'Accessories'].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEcCategory(c)}
                      className={`whitespace-nowrap cursor-pointer transition-colors ${
                        ecCategory === c ? 'text-stone-950 font-semibold underline underline-offset-4' : 'hover:text-stone-900'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </nav>
                <button
                  type="button"
                  onClick={() => setEcCartOpen(!ecCartOpen)}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-stone-900 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span className="tabular-nums">Bag ({cartCount})</span>
                </button>
              </header>

              <section className="grid md:grid-cols-2 gap-8 px-6 md:px-10 py-10 items-stretch border-b border-stone-200">
                <div className="flex flex-col justify-center">
                  <p className="text-xs text-stone-500 mb-3">Autumn Studio Collection · Direct to Door</p>
                  <h1 className="text-3xl md:text-4xl font-serif font-bold tracking-tight text-stone-900 leading-tight max-w-md">
                    Curated everyday luxury, simplified.
                  </h1>
                  <p className="text-sm text-stone-600 mt-4 max-w-md leading-relaxed">
                    Crafted in small batches using organic linen, travertine stone, and brushed merino wool.
                  </p>
                  <div className="mt-6">
                    <button
                      type="button"
                      onClick={() => setEcCategory('Home')}
                      className="px-5 py-2.5 bg-stone-900 text-white text-xs font-semibold rounded-lg hover:bg-stone-800 transition-colors cursor-pointer"
                    >
                      Explore Home Collection
                    </button>
                  </div>
                </div>
                <div className="overflow-hidden rounded-xl bg-stone-100">
                  <img
                    src={TEMPLATE_PREVIEW_IMAGES.ecommerce}
                    alt="Essentials minimalist e-commerce showcase"
                    className="w-full h-64 md:h-full object-cover"
                  />
                </div>
              </section>

              <section className="px-6 md:px-10 py-10">
                <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                  <h2 className="text-lg font-semibold text-stone-900">Featured Goods</h2>
                  <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg">
                    {['All', 'Apparel', 'Home', 'Accessories'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setEcCategory(c)}
                        className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                          ecCategory === c ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {ECOMMERCE_PRODUCTS.filter((p) => ecCategory === 'All' || p.category === ecCategory).map(
                    (product) => (
                      <div
                        key={product.id}
                        className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                      >
                        <div>
                          <div className="text-xs text-stone-500 flex items-center gap-1.5 mb-2">
                            <span>{product.category}</span>
                            <span aria-hidden="true">·</span>
                            <span>{product.note}</span>
                          </div>
                          <h3 className="font-semibold text-stone-900">{product.name}</h3>
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-stone-100">
                          <span className="font-semibold text-stone-900 tabular-nums">
                            ${product.price}.00
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEcCart((prev) => ({
                                ...prev,
                                [product.id]: (prev[product.id] || 0) + 1,
                              }));
                              setEcCartOpen(true);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white text-xs font-medium cursor-pointer"
                          >
                            Add to Bag
                          </button>
                        </div>
                      </div>
                    )
                  )}
                </div>
              </section>

              {ecCartOpen && (
                <div className="border-t border-stone-200 bg-white px-6 md:px-10 py-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-stone-900">Shopping Bag Preview</h3>
                    <button
                      type="button"
                      onClick={() => setEcCartOpen(false)}
                      className="text-xs text-stone-500 hover:text-stone-900 cursor-pointer"
                    >
                      Close Bag
                    </button>
                  </div>
                  {cartCount === 0 ? (
                    <p className="text-sm text-stone-500">Your shopping bag is currently empty.</p>
                  ) : (
                    <div className="space-y-3">
                      {ECOMMERCE_PRODUCTS.filter((p) => (ecCart[p.id] || 0) > 0).map((item) => (
                        <div key={item.id} className="flex items-center justify-between text-sm">
                          <span>{item.name}</span>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                setEcCart((prev) => ({
                                  ...prev,
                                  [item.id]: Math.max(0, (prev[item.id] || 0) - 1),
                                }))
                              }
                              className="p-1 border border-stone-200 rounded cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="tabular-nums w-4 text-center">{ecCart[item.id]}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setEcCart((prev) => ({
                                  ...prev,
                                  [item.id]: (prev[item.id] || 0) + 1,
                                }))
                              }
                              className="p-1 border border-stone-200 rounded cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                            <span className="tabular-nums font-medium w-16 text-right">
                              ${item.price * (ecCart[item.id] || 0)}
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="pt-3 border-t border-stone-200 flex items-center justify-between font-semibold">
                        <span>Estimated Subtotal</span>
                        <span className="tabular-nums">${cartTotal}.00</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {template === 'agency' && (
            <div className="min-h-full bg-white text-slate-900">
              <header className="px-6 md:px-10 py-4 border-b border-slate-200 flex items-center justify-between gap-6">
                <span className="text-lg font-bold tracking-tight whitespace-nowrap">Studio Flow</span>
                <nav className="hidden sm:flex items-center gap-6 text-xs font-medium text-slate-600">
                  <span className="whitespace-nowrap">Capabilities</span>
                  <span className="whitespace-nowrap">Selected Work</span>
                  <span className="whitespace-nowrap">Testimonials</span>
                </nav>
                <button
                  type="button"
                  onClick={() => setAgencyQuoteSent(true)}
                  className="px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  Request Proposal
                </button>
              </header>

              <section className="px-6 md:px-10 py-12 grid md:grid-cols-2 gap-8 items-stretch border-b border-slate-200">
                <div className="flex flex-col justify-center">
                  <p className="text-xs text-slate-500 mb-3">Digital Product & Brand Engineering</p>
                  <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-slate-950 leading-tight">
                    We build bold digital experiences that convert.
                  </h1>
                  <p className="text-sm text-slate-600 mt-4 leading-relaxed">
                    From high-speed Next-Gen web platforms to custom storefront systems, we partner with growing teams worldwide.
                  </p>
                  <div className="mt-6 flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAgencyTab('commerce')}
                      className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Explore Capabilities
                    </button>
                  </div>
                </div>
                <div className="overflow-hidden rounded-xl bg-slate-100">
                  <img
                    src={TEMPLATE_PREVIEW_IMAGES.agency}
                    alt="Studio Flow creative digital agency demo"
                    className="w-full h-64 md:h-full object-cover"
                  />
                </div>
              </section>

              <section className="px-6 md:px-10 py-8 grid grid-cols-2 md:grid-cols-4 gap-6 border-b border-slate-200 bg-slate-50">
                <div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">120+</p>
                  <p className="text-xs text-slate-500 mt-1">Websites Shipped</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">99.2%</p>
                  <p className="text-xs text-slate-500 mt-1">Core Web Vitals Score</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">+140%</p>
                  <p className="text-xs text-slate-500 mt-1">Avg Lead Growth (6 Mo)</p>
                </div>
                <div>
                  <p className="text-2xl font-bold text-slate-900 tabular-nums">4 Days</p>
                  <p className="text-xs text-slate-500 mt-1">Average Launch Sprint</p>
                </div>
              </section>

              <section className="px-6 md:px-10 py-10">
                <div className="flex flex-wrap items-center gap-2 p-1 bg-slate-100 rounded-lg w-fit mb-6">
                  {(
                    [
                      ['architecture', '01. Web Architecture'],
                      ['commerce', '02. E-Commerce'],
                      ['systems', '03. Design Systems'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAgencyTab(key)}
                      className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                        agencyTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="p-6 rounded-xl border border-slate-200 bg-white">
                  <h3 className="text-lg font-semibold text-slate-900 mb-2">
                    {agencyTab === 'architecture'
                      ? 'Fast, SEO-Ready Web Architecture'
                      : agencyTab === 'commerce'
                      ? 'Custom Storefronts & Checkout Conversion'
                      : 'Modular Component & CMS Systems'}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                    {agencyTab === 'architecture'
                      ? 'Built with TypeScript, clean semantic HTML, and structured metadata so search engines index every landing page immediately.'
                      : agencyTab === 'commerce'
                      ? 'Streamlined shopping bags, fast mobile product filters, and distraction-free checkout layouts designed for maximum conversions.'
                      : 'Easy-to-edit admin panels so non-technical founders can update headlines, media, and landing pages in seconds.'}
                  </p>
                  {agencyQuoteSent && (
                    <p className="mt-4 text-xs font-medium text-emerald-700 inline-flex items-center gap-1.5">
                      <Check className="w-4 h-4" />
                      <span>Demo inquiry interaction verified — ready for custom integration.</span>
                    </p>
                  )}
                </div>
              </section>
            </div>
          )}

          {template === 'saas' && (
            <div className="min-h-full bg-slate-50 text-slate-900">
              <header className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-6">
                <span className="text-base font-bold tracking-tight whitespace-nowrap">FinaMetric</span>
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['Q3', 'Q4'] as const).map((period) => (
                    <button
                      key={period}
                      type="button"
                      onClick={() => setSaasPeriod(period)}
                      className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                        saasPeriod === period ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {period} 2026
                    </button>
                  ))}
                </div>
              </header>

              <div className="p-6 md:p-8 space-y-6">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Total Revenue</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {saasPeriod === 'Q4' ? '$1,482,650' : '$1,210,400'}
                    </p>
                    <p className="text-xs text-emerald-700 mt-1 inline-flex items-center gap-1 tabular-nums">
                      <TrendingUp className="w-3 h-3" />
                      <span>+18.4% YoY</span>
                    </p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Net Profit</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {saasPeriod === 'Q4' ? '$312,890' : '$264,120'}
                    </p>
                    <p className="text-xs text-emerald-700 mt-1 tabular-nums">+12.1% Margin</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Monthly Recurring</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {saasPeriod === 'Q4' ? '$495,210' : '$418,900'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 tabular-nums">Net Retention 108%</p>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-4">
                    <p className="text-xs text-slate-500">Customer CAC</p>
                    <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                      {saasPeriod === 'Q4' ? '$415' : '$468'}
                    </p>
                    <p className="text-xs text-emerald-700 mt-1 tabular-nums">-11.3% Optimized</p>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Product Revenue Breakdown ({saasPeriod})
                    </h3>
                    <span className="text-xs text-slate-500">USD · Audited</span>
                  </div>
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-3 font-medium">Product Tier</th>
                        <th className="px-5 py-3 font-medium text-right">Accounts</th>
                        <th className="px-5 py-3 font-medium text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums">
                      <tr>
                        <td className="px-5 py-3 font-medium">Enterprise Cloud Desk</td>
                        <td className="px-5 py-3 text-right">{saasPeriod === 'Q4' ? '142' : '118'}</td>
                        <td className="px-5 py-3 text-right font-semibold">
                          {saasPeriod === 'Q4' ? '$840,200' : '$692,000'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-5 py-3 font-medium">Growth Analytics Suite</td>
                        <td className="px-5 py-3 text-right">{saasPeriod === 'Q4' ? '486' : '410'}</td>
                        <td className="px-5 py-3 text-right font-semibold">
                          {saasPeriod === 'Q4' ? '$485,450' : '$390,400'}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-5 py-3 font-medium">Starter API Tier</td>
                        <td className="px-5 py-3 text-right">{saasPeriod === 'Q4' ? '1,120' : '980'}</td>
                        <td className="px-5 py-3 text-right font-semibold">
                          {saasPeriod === 'Q4' ? '$157,000' : '$128,000'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {template === 'editorial' && (
            <div className="min-h-full bg-[#FCFBF7] text-stone-900">
              <header className="px-6 md:px-10 py-5 border-b border-stone-300 text-center">
                <p className="text-xs text-stone-500 mb-1">Global Edition · Architecture & Culture</p>
                <h1 className="text-3xl font-serif font-bold tracking-tight text-stone-950">
                  THE URBANIST
                </h1>
                <div className="flex items-center justify-center gap-6 mt-4 text-xs font-medium text-stone-600">
                  {(['World', 'Architecture', 'Economy'] as const).map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setEdSection(sec)}
                      className={`cursor-pointer ${
                        edSection === sec ? 'text-stone-950 font-semibold underline underline-offset-4' : 'hover:text-stone-900'
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              </header>

              <main className="px-6 md:px-10 py-8 grid md:grid-cols-3 gap-8">
                <article className="md:col-span-2 pr-0 md:pr-6 md:border-r border-stone-200">
                  <p className="text-xs text-red-700 font-semibold mb-2">{edSection} Dispatch</p>
                  <h2 className="text-2xl md:text-3xl font-serif font-bold leading-snug text-stone-950">
                    {edSection === 'World'
                      ? 'Reimagining Urban Futures: How Transit Corridors Are Reshaping Major Capitals'
                      : edSection === 'Architecture'
                      ? 'Passive Timber Towers Set New Benchmarks for Low-Carbon Civic Engineering'
                      : 'Regional Manufacturing Hubs Accelerate Automated Clean Supply Chains'}
                  </h2>
                  <p className="text-xs text-stone-500 mt-2 mb-5">
                    By Senior Editorial Desk · 6 min read
                  </p>
                  <img
                    src={TEMPLATE_PREVIEW_IMAGES.editorial}
                    alt="The Urbanist editorial portal demo"
                    className="w-full h-60 object-cover rounded-lg mb-5"
                  />
                  <p className="text-sm text-stone-700 leading-relaxed">
                    Architects and municipal planners across Europe, North America, and Asia are replacing single-use transit corridors with mixed-density neighborhood spines designed for walkability, daylight, and long-term resilience.
                  </p>
                </article>
                <aside className="space-y-5">
                  <h3 className="text-xs font-bold tracking-wide text-stone-500 border-b border-stone-200 pb-2">
                    Latest Dispatches
                  </h3>
                  <div className="space-y-4">
                    <div className="pb-4 border-b border-stone-200">
                      <p className="text-xs text-stone-500">Paris · 2h ago</p>
                      <h4 className="font-serif font-semibold text-stone-900 mt-1">
                        Green Infrastructure Reconnects Historic Riverfront Districts
                      </h4>
                    </div>
                    <div className="pb-4 border-b border-stone-200">
                      <p className="text-xs text-stone-500">Tokyo · 4h ago</p>
                      <h4 className="font-serif font-semibold text-stone-900 mt-1">
                        Vertical Living & Micro-Grid Efficiency in Dense Neighborhoods
                      </h4>
                    </div>
                    <div>
                      <p className="text-xs text-stone-500">Toronto · 6h ago</p>
                      <h4 className="font-serif font-semibold text-stone-900 mt-1">
                        Civic Libraries Double as Climate Resilience Shelters
                      </h4>
                    </div>
                  </div>
                </aside>
              </main>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
