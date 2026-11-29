import React, { useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Search,
  ShoppingBag,
  Info,
  Plus,
} from 'lucide-react';
import { AffiliateProduct } from '../../types';
import { db } from '../../services/db';
import { buildAmazonAffiliateUrl } from '../../utils/affiliateUrl';

interface AffiliateStoreViewProps {
  products: AffiliateProduct[];
  amazonAffiliateTag?: string;
  onBackHome: () => void;
  isAdminAuthenticated?: boolean;
  onOpenAdminAffiliate?: () => void;
}

const ProductCardImage: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 via-slate-50 to-amber-50/70 dark:from-slate-800 dark:via-slate-800 dark:to-slate-900 p-6 text-center">
        <ShoppingBag className="w-10 h-10 text-amber-600/70 dark:text-amber-400/70 mb-2" />
        <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 line-clamp-1 max-w-[80%]">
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
      className="w-full h-full object-contain p-4 group-hover:scale-103 transition-transform duration-300"
    />
  );
};

export const AffiliateStoreView: React.FC<AffiliateStoreViewProps> = ({
  products,
  amazonAffiliateTag,
  onBackHome,
  isAdminAuthenticated,
  onOpenAdminAffiliate,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  const publishedProducts = products.filter((p) => p.status === 'published');

  const categories = ['All', ...Array.from(new Set(publishedProducts.map((p) => p.category).filter(Boolean)))];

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

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Top Navigation & Optional Admin Quick Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Frontpage</span>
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

      {/* Storefront Header & FTC Amazon Associate Disclosure */}
      <header className="space-y-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 max-w-2xl">
          <p className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Alif News 24 Gear & Recommendations
          </p>
          <h1 className="font-['Playfair_Display',Georgia,serif] text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Curated Amazon Products
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Handpicked electronics, workspace gear, books, and everyday essentials reviewed by our editorial desk.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-400">
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong className="text-slate-800 dark:text-slate-200">Affiliate Disclosure:</strong> As an Amazon Associate, Alif News 24 earns from qualifying purchases. Clicking “View on Amazon” opens the official Amazon product page at no extra cost to you.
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
            const targetHref = buildAmazonAffiliateUrl(product.amazonUrl, amazonAffiliateTag);
            return (
              <article
                key={product.id}
                className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
              >
                <div>
                  {/* Image Stage (4:3 uniform) */}
                  <div className="aspect-4/3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-100 dark:border-slate-800 overflow-hidden">
                    <ProductCardImage src={product.imageUrl} alt={product.title} />
                  </div>

                  {/* Product Details (Strict Zero-Pill Clean Typography) */}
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
                      {product.title}
                    </h2>

                    {product.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                        {product.description}
                      </p>
                    )}
                  </div>
                </div>

                {/* Pricing + Single Primary CTA */}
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

                  <a
                    href={targetHref}
                    target="_blank"
                    rel="nofollow sponsored noopener noreferrer"
                    onClick={() => handleProductClick(product.id)}
                    className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs tracking-wide transition-colors"
                  >
                    <span>View on Amazon</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
