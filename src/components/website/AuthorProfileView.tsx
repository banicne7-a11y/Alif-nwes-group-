import React from 'react';
import { ArrowLeft, Mail, ShieldCheck, Calendar, Clock } from 'lucide-react';
import { Post } from '../../types';
import { ALIF_SHEEN_AUTHOR, isAlifSheenAuthor } from '../../data/editorialContent';
import { getPostPublicPath, COUNTRY_EDITIONS } from '../../utils/countryEditions';

interface AuthorProfileViewProps {
  posts: Post[];
  authorSlug: string;
  darkMode: boolean;
  onSelectArticle: (post: Post) => void;
  onBackHome: () => void;
}

export const AuthorProfileView: React.FC<AuthorProfileViewProps> = ({
  posts,
  authorSlug,
  darkMode,
  onSelectArticle,
  onBackHome,
}) => {
  const normalizedSlug = (authorSlug || ALIF_SHEEN_AUTHOR.slug).toLowerCase().trim();
  const isAlif = normalizedSlug === ALIF_SHEEN_AUTHOR.slug || normalizedSlug.includes('alif');
  const displayName = isAlif
    ? ALIF_SHEEN_AUTHOR.name
    : normalizedSlug
        .split('-')
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');

  const authorArticles = posts
    .filter((p) => {
      if (p.status !== 'published') return false;
      const aName = p.author?.name || '';
      return isAlif
        ? isAlifSheenAuthor(aName)
        : aName.toLowerCase().includes(displayName.toLowerCase());
    })
    .sort((a, b) =>
      String(b.publishedAt || b.updatedAt || '').localeCompare(String(a.publishedAt || a.updatedAt || ''))
    );

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-8">
      <button
        type="button"
        onClick={onBackHome}
        className="flex items-center gap-2 text-xs font-bold text-sky-600 hover:text-sky-700 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Frontpage News
      </button>

      {/* Author Profile Header */}
      <section
        className={`rounded-2xl border p-6 sm:p-10 shadow-xs ${
          darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
        }`}
      >
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
          {/* Dignified Photo Placeholder */}
          <div
            className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-br from-slate-900 via-slate-800 to-red-700 text-white flex flex-col items-center justify-center shrink-0 ring-4 ring-red-600/15 select-none"
            aria-label={`${displayName} photo placeholder`}
          >
            <span className="font-serif font-black text-3xl sm:text-4xl tracking-tight leading-none">
              {initials || 'AS'}
            </span>
            <span className="text-[9px] uppercase tracking-widest text-slate-300 mt-1 font-semibold">
              Editor
            </span>
          </div>

          <div className="space-y-2.5 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-red-600">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verified Author
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {authorArticles.length} Published {authorArticles.length === 1 ? 'Article' : 'Articles'}
              </span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-serif font-black tracking-tight text-slate-900 dark:text-white">
              {displayName}
            </h1>
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
              {isAlif ? ALIF_SHEEN_AUTHOR.role : 'Editorial Contributor'} · {ALIF_SHEEN_AUTHOR.organization}
            </p>
            <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300 max-w-2xl">
              {isAlif
                ? ALIF_SHEEN_AUTHOR.bio
                : `${displayName} contributes reporting and analysis for Alif News 24 (official1.online), operated by Alif Sheen Group.`}
            </p>

            {isAlif && (
              <div className="pt-2 flex flex-wrap items-center gap-4 text-xs">
                <a
                  href={`mailto:${ALIF_SHEEN_AUTHOR.email}`}
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5 text-red-600" />
                  <span>{ALIF_SHEEN_AUTHOR.email}</span>
                </a>
                <a
                  href="/page/editorial-policy"
                  className="font-semibold text-slate-500 hover:text-red-600 transition-colors underline underline-offset-2"
                >
                  Editorial Policy
                </a>
                <a
                  href="/page/corrections-policy"
                  className="font-semibold text-slate-500 hover:text-red-600 transition-colors underline underline-offset-2"
                >
                  Corrections Policy
                </a>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Author Articles List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="text-xl font-serif font-bold text-slate-900 dark:text-white">
            Articles by {displayName}
          </h2>
          <span className="text-xs font-semibold text-slate-500">
            Latest coverage
          </span>
        </div>

        {authorArticles.length === 0 ? (
          <div
            className={`rounded-2xl border p-8 text-center text-sm text-slate-500 ${
              darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
            }`}
          >
            No published articles are loaded for {displayName} right now. Check back shortly.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {authorArticles.map((post) => {
              const postPath = getPostPublicPath(post);
              const editionLabel = post.targetCountry
                ? COUNTRY_EDITIONS[post.targetCountry]?.label || 'Global'
                : 'Global';
              return (
                <article
                  key={post.id}
                  className={`rounded-2xl border overflow-hidden flex flex-col transition-shadow hover:shadow-md ${
                    darkMode ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
                  }`}
                >
                  {post.featuredImage && (
                    <a
                      href={postPath}
                      onClick={(e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                          e.preventDefault();
                          onSelectArticle(post);
                        }
                      }}
                      className="block aspect-[16/9] bg-slate-100 dark:bg-slate-800 overflow-hidden"
                    >
                      <img
                        src={post.featuredImage}
                        alt={post.title}
                        loading="lazy"
                        className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-300"
                      />
                    </a>
                  )}
                  <div className="p-5 flex-1 flex flex-col space-y-2.5">
                    <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-red-600">
                      <span>{post.category || 'News'}</span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="text-slate-500 font-semibold">{editionLabel}</span>
                    </div>
                    <h3 className="font-serif font-bold text-lg leading-snug text-slate-900 dark:text-white">
                      <a
                        href={postPath}
                        onClick={(e) => {
                          if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                            e.preventDefault();
                            onSelectArticle(post);
                          }
                        }}
                        className="hover:text-red-600 transition-colors"
                      >
                        {post.title}
                      </a>
                    </h3>
                    {post.excerpt && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-2 flex-1">
                        {post.excerpt}
                      </p>
                    )}
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {(post.publishedAt || post.updatedAt || '').slice(0, 10)}
                      </span>
                      {post.readTime && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {post.readTime}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
