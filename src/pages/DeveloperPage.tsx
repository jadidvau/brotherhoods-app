import { useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Code2,
  FileText,
  FlaskConical,
  GitBranch,
  GraduationCap,
  MapPin,
  Scale,
} from 'lucide-react';
import { APP_VERSION_CODE, APP_VERSION_NAME } from '../config/appVersion';
import { useLanguage } from '../context/LanguageContext';

interface DeveloperPageProps {
  onBack: () => void;
}

interface InterestItem {
  id: string;
  en: string;
  bn: string;
}

interface PaperItem {
  id: string;
  title: string;
  year: string;
  identifier: string;
  href: string;
  tags: string[];
}

const INTERESTS: InterestItem[] = [
  { id: 'forensic', en: 'Forensic Evidence', bn: 'ফরেনসিক এভিডেন্স' },
  { id: 'criminal', en: 'Criminal Law', bn: 'ফৌজদারি আইন' },
  { id: 'legal-studies', en: 'Legal Studies', bn: 'আইনি গবেষণা' },
  { id: 'judiciary', en: 'Bangladesh Judiciary', bn: 'বাংলাদেশ বিচারব্যবস্থা' },
  { id: 'environmental', en: 'Environmental Law', bn: 'পরিবেশ আইন' },
];

const PAPERS: PaperItem[] = [
  {
    id: 'forensic-courts-2025',
    title: 'Legal Framework to Introduction Forensic Evidence in Bangladeshi Courts: An Analysis',
    year: '2025',
    identifier: 'DOI: 10.2139/ssrn.5610871',
    href: 'https://doi.org/10.2139/ssrn.5610871',
    tags: ['forensic', 'criminal', 'legal-studies', 'judiciary'],
  },
  {
    id: 'diplomatic-immunity-2025',
    title: 'Re-evaluation of the Concept of Diplomatic Immunity in Contemporary International Law',
    year: '2025',
    identifier: 'SSRN 6700678',
    href: 'https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6700678',
    tags: ['legal-studies'],
  },
];

const EXTERNAL_PROFILES = [
  {
    id: 'scholar',
    title: 'Google Scholar',
    subtitleEn: 'Citations, papers & academic profile',
    subtitleBn: 'সাইটেশন, গবেষণাপত্র ও একাডেমিক প্রোফাইল',
    href: 'https://scholar.google.com/citations?user=5GlWqbwAAAAJ&hl=en',
    icon: GraduationCap,
  },
  {
    id: 'researchgate',
    title: 'ResearchGate',
    subtitleEn: 'Research network & publications',
    subtitleBn: 'গবেষণা নেটওয়ার্ক ও প্রকাশনা',
    href: 'https://www.researchgate.net/profile/Jadid-Mollik',
    icon: FlaskConical,
  },
  {
    id: 'github',
    title: 'GitHub',
    subtitleEn: 'Source repositories & app releases',
    subtitleBn: 'সোর্স রিপোজিটরি ও অ্যাপ রিলিজ',
    href: 'https://github.com/jadidvau',
    icon: GitBranch,
  },
];

export function DeveloperPage({ onBack }: DeveloperPageProps) {
  const { lang, t } = useLanguage();
  const [selectedInterest, setSelectedInterest] = useState<string | null>(null);

  const visiblePapers = selectedInterest
    ? PAPERS.filter((p) => p.tags.includes(selectedInterest))
    : PAPERS;

  const activeInterestLabel = selectedInterest
    ? INTERESTS.find((i) => i.id === selectedInterest)?.[lang]
    : null;

  return (
    <div className="p-4 pb-10 space-y-5 animate-fade-up">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] px-2 -ml-2 flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-800 dark:hover:text-emerald-300 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span className="whitespace-nowrap">{t('back')}</span>
        </button>
        <span className="px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/60 dark:border-amber-700/50 whitespace-nowrap">
          {t('devBadge')}
        </span>
      </div>

      {/* Screen Title */}
      <div className="space-y-0.5 px-0.5">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {t('aboutDeveloperHeader')}
        </h1>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {t('devSubtitle')}
        </p>
      </div>

      {/* Hero Profile Card */}
      <section className="rounded-3xl bg-emerald-royal-gradient text-white p-6 shadow-lg shadow-emerald-950/15 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-12 w-40 h-40 rounded-full bg-amber-300/15 blur-2xl"
        />
        <div className="relative space-y-4">
          <div className="flex items-center gap-4">
            {/* Monogram Avatar JM */}
            <div className="p-[2.5px] rounded-2xl bg-gradient-to-br from-amber-200 via-amber-400 to-emerald-300 shrink-0 shadow-md">
              <div className="w-16 h-16 rounded-[13.5px] bg-emerald-950 flex items-center justify-center">
                <span className="text-2xl font-bold tracking-tight text-amber-300">JM</span>
              </div>
            </div>

            <div className="min-w-0 space-y-1">
              <h2 className="text-xl font-bold text-white leading-tight truncate">
                Jadid Mollik
              </h2>
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <Scale className="w-3.5 h-3.5 shrink-0" />
                <span>{t('devRole')}</span>
              </p>
            </div>
          </div>

          <p className="text-sm text-emerald-50/95 leading-relaxed">
            {t('devBio')}
          </p>

          <div className="pt-3 border-t border-white/15 space-y-2 text-xs text-emerald-100/95">
            <div className="flex items-start gap-2.5">
              <GraduationCap className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-200/90">
                  {t('devEducationLabel')}
                </div>
                <div className="font-medium text-white">
                  {t('devEducationValue')}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-amber-200/90">
                  {t('devInstitutionLabel')}
                </div>
                <div className="font-medium text-white">
                  {t('devInstitutionValue')}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Research Interests */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>{t('devInterestsTitle')}</span>
          </h3>
          {selectedInterest && (
            <button
              type="button"
              onClick={() => setSelectedInterest(null)}
              className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              {t('all')}
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {INTERESTS.map((item) => {
            const active = selectedInterest === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setSelectedInterest((prev) => (prev === item.id ? null : item.id))
                }
                className={`min-h-[38px] px-3.5 rounded-full text-xs font-semibold transition-all active:scale-[0.97] whitespace-nowrap border ${
                  active
                    ? 'bg-emerald-800 text-amber-200 border-emerald-800 dark:bg-emerald-700 dark:text-amber-100 dark:border-emerald-600 shadow-sm'
                    : 'bg-emerald-50/70 text-emerald-900 border-emerald-200/80 hover:bg-emerald-100/80 dark:bg-slate-800/80 dark:text-emerald-200 dark:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                {lang === 'bn' ? item.bn : item.en}
              </button>
            );
          })}
        </div>
      </section>

      {/* Selected Research & Papers */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>{t('devPapersTitle')}</span>
          </h3>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {visiblePapers.length}/{PAPERS.length}
          </span>
        </div>

        {visiblePapers.length === 0 ? (
          <div className="py-4 text-center space-y-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('devNoMatchingPapers')}{' '}
              {activeInterestLabel ? `(${activeInterestLabel})` : ''}
            </p>
            <button
              type="button"
              onClick={() => setSelectedInterest(null)}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              {t('devShowAllPapers')}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visiblePapers.map((paper, idx) => (
              <a
                key={paper.id}
                href={paper.href}
                target="_blank"
                rel="noopener noreferrer"
                className={`group flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-1 transition-colors`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 leading-snug transition-colors">
                    <span className="text-emerald-700 dark:text-amber-400 font-bold tabular-nums mr-1.5">
                      {idx + 1}.
                    </span>
                    {paper.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums break-words">
                    <span>{paper.year}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="font-mono">{paper.identifier}</span>
                  </div>
                </div>
                <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 group-hover:bg-emerald-800 group-hover:text-white dark:group-hover:bg-emerald-700 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0 transition-colors mt-0.5">
                  <ArrowUpRight className="w-4 h-4" />
                </span>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Profiles & Links */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Code2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <span>{t('devProfilesTitle')}</span>
        </h3>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {EXTERNAL_PROFILES.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.id}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group min-h-[58px] py-2.5 first:pt-1 last:pb-1 flex items-center gap-3.5 transition-colors"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/70 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0 group-hover:bg-emerald-800 group-hover:text-amber-200 dark:group-hover:bg-emerald-700 transition-colors">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 group-hover:text-emerald-800 dark:group-hover:text-emerald-300 truncate transition-colors">
                    {item.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {lang === 'bn' ? item.subtitleBn : item.subtitleEn}
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-emerald-700 dark:group-hover:text-emerald-300 shrink-0 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </a>
            );
          })}
        </div>
      </section>

      {/* Quiet Footer Version */}
      <p className="text-center text-[11px] text-slate-500 dark:text-slate-400 tabular-nums pt-1">
        Brotherhood&apos;S · v{APP_VERSION_NAME} ({APP_VERSION_CODE})
      </p>
    </div>
  );
}
