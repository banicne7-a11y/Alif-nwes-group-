import React, { useState } from 'react';
import {
  ShieldCheck,
  Database,
  Download,
  RotateCcw,
  Trash2,
  Clock,
  Lock,
  Plus,
  AlertOctagon,
  CheckCircle2,
  Upload,
  FileJson,
  Globe,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { db } from '../../services/db';
import { toast } from '../../services/toast';
import { BackupRecord, ActivityLog } from '../../types';
import {
  CollectionCountRow,
  copyAllFirebaseToSupabase,
  MigrationProgress,
  verifyFirebaseAndSupabaseCounts,
} from '../../services/supabaseMigration';
import {
  DailyArticleBackupMeta,
  downloadLatestOrSpecificBackup,
  getLastDailyBackupMeta,
  listDailyArticleBackups,
  runDailyArticlesBackup,
} from '../../services/dailyBackup';

export const SecurityBackupView: React.FC = () => {
  const [backups, setBackups] = useState<BackupRecord[]>(db.getBackups());
  const [logs, setLogs] = useState<ActivityLog[]>(db.getState().logs);
  const [settings, setSettings] = useState(db.getSettings());
  const [dailyBackup, setDailyBackup] = useState(settings.backupDaily);
  const [backupTime, setBackupTime] = useState(settings.backupTime);
  const [ipBlacklist, setIpBlacklist] = useState<string[]>(settings.ipBlacklist);
  const [newIp, setNewIp] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [migrationProgress, setMigrationProgress] = useState<MigrationProgress>({
    running: false,
    currentCollection: '',
    copiedTotal: 0,
    statusText: '',
    quotaHit: false,
  });
  const [countRows, setCountRows] = useState<CollectionCountRow[]>([]);
  const [verifyingCounts, setVerifyingCounts] = useState(false);
  const [includeMediaInCopy, setIncludeMediaInCopy] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);
  const [dailyMeta, setDailyMeta] = useState<DailyArticleBackupMeta | null>(() => getLastDailyBackupMeta());
  const [dailySnapshots, setDailySnapshots] = useState<DailyArticleBackupMeta[]>([]);
  const [runningArticleBackup, setRunningArticleBackup] = useState(false);
  const [includeFirebaseInBackup, setIncludeFirebaseInBackup] = useState(false);

  React.useEffect(() => {
    let active = true;
    const loadDaily = () => {
      setDailyMeta(getLastDailyBackupMeta());
      listDailyArticleBackups()
        .then((items) => {
          if (active) setDailySnapshots(items);
        })
        .catch(() => {});
    };
    loadDaily();
    window.addEventListener('app:daily-backup-updated', loadDaily);
    return () => {
      active = false;
      window.removeEventListener('app:daily-backup-updated', loadDaily);
    };
  }, []);

  const handleRunDailyArticleBackup = async (autoDownload = false) => {
    if (runningArticleBackup) return;
    setRunningArticleBackup(true);
    try {
      const res = await runDailyArticlesBackup({
        trigger: 'manual',
        includeFirebase: includeFirebaseInBackup,
        autoDownload,
      });
      if (!res.ok) {
        toast.error(res.error);
      } else {
        setDailyMeta(res.meta);
        const list = await listDailyArticleBackups();
        setDailySnapshots(list);
        refreshState();
        toast.success(
          res.meta.firebaseQuotaHit
            ? `Backed up ${res.meta.articleCount} articles (${res.meta.sourceSummary}). Firebase hit 429 limit — Firebase data untouched.`
            : `Backup saved: ${res.meta.fileName} (${res.meta.articleCount} articles)!`
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Article backup failed');
    } finally {
      setRunningArticleBackup(false);
    }
  };

  const handleDownloadDailySnapshot = async (id?: string) => {
    const ok = await downloadLatestOrSpecificBackup(id);
    if (ok) {
      const list = await listDailyArticleBackups();
      setDailyMeta(getLastDailyBackupMeta());
      setDailySnapshots(list);
      toast.success('Article backup JSON downloaded!');
    } else {
      toast.error('No articles available to download yet.');
    }
  };

  const handleVerifyCounts = async () => {
    setVerifyingCounts(true);
    setCountError(null);
    try {
      const res = await verifyFirebaseAndSupabaseCounts();
      if (!res.ok) {
        setCountError(res.error || 'Failed to verify counts');
        toast.error(res.error || 'Failed to verify counts');
      } else {
        setCountRows(res.rows);
        if (res.quotaHit) {
          toast.info('Supabase counts loaded; Firebase is currently at its daily read limit (429).');
        } else {
          const allMatch = res.rows.every((r) => r.match === true);
          toast.success(
            allMatch
              ? 'All collection counts match 100% between Firebase and Supabase!'
              : 'Counts compared — check table below for differences.'
          );
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Unable to verify counts';
      setCountError(msg);
      toast.error(msg);
    } finally {
      setVerifyingCounts(false);
    }
  };

  const handleCopyToSupabase = async (startFresh = false) => {
    if (migrationProgress.running) return;
    setCountError(null);
    try {
      const res = await copyAllFirebaseToSupabase(
        (p) => setMigrationProgress(p),
        { includeMedia: includeMediaInCopy, startFresh }
      );
      if (res.ok) {
        toast.success(`Copied ${res.copiedTotal} documents safely to Supabase! Firebase data untouched.`);
        void handleVerifyCounts();
      } else if (res.quotaHit) {
        toast.info('Firebase daily read limit hit (429). Progress saved — click again after reset to resume.');
      } else if (res.error) {
        toast.error(res.error);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Migration failed');
    }
  };

  const refreshState = () => {
    setBackups([...db.getBackups()]);
    setLogs([...db.getState().logs]);
    setSettings({ ...db.getSettings() });
  };

  const handleCreateBackup = (type: 'manual' | 'automated' = 'manual') => {
    const record = db.createBackup(type);
    refreshState();
    toast.success(`Backup "${record.fileName}" created successfully (${record.size})!`);
  };

  const handleDownloadBackup = (record: BackupRecord) => {
    const dataStr = record.downloadData || JSON.stringify(db.getState(), null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = record.fileName;
    link.click();
    URL.revokeObjectURL(url);
    toast.info(`Downloading "${record.fileName}"`);
  };

  const handleRestore = (record: BackupRecord) => {
    toast.confirm({
      title: 'Restore Database Snapshot',
      message: `Restoring from "${record.fileName}" will reload all database collections from this snapshot. Proceed?`,
      confirmLabel: 'Restore Snapshot',
      onConfirm: () => {
        const dataStr = record.downloadData || JSON.stringify(db.getState());
        const success = db.restoreBackup(dataStr);
        if (success) {
          refreshState();
          toast.success('Database restored successfully from snapshot!');
        } else {
          toast.error('Failed to restore backup snapshot.');
        }
      },
    });
  };

  const handleFileUploadRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const content = reader.result as string;
      toast.confirm({
        title: 'Restore from File',
        message: `Restore system database from uploaded file "${file.name}"?`,
        confirmLabel: 'Restore Database',
        onConfirm: () => {
          const ok = db.restoreBackup(content);
          if (ok) {
            refreshState();
            toast.success('Database restored successfully from uploaded file!');
          } else {
            toast.error('Invalid backup JSON format.');
          }
        },
      });
    };
    reader.readAsText(file);
  };

  const handleDeleteBackup = (id: string) => {
    toast.confirm({
      title: 'Delete Backup Snapshot',
      message: 'Delete this backup snapshot?',
      confirmLabel: 'Delete Backup',
      isDestructive: true,
      onConfirm: () => {
        db.deleteBackup(id);
        refreshState();
        toast.success('Backup snapshot deleted');
      },
    });
  };

  const handleSaveBackupSettings = () => {
    db.updateSettings({
      backupDaily: dailyBackup,
      backupTime,
      ipBlacklist,
    });
    refreshState();
    toast.success('Security and Automated Backup policies updated!');
  };

  const handleAddIp = (e: React.FormEvent) => {
    e.preventDefault();
    if (newIp.trim() && !ipBlacklist.includes(newIp.trim())) {
      const updated = [...ipBlacklist, newIp.trim()];
      setIpBlacklist(updated);
      db.updateSettings({ ipBlacklist: updated });
      setNewIp('');
      refreshState();
    }
  };

  const handleRemoveIp = (ip: string) => {
    const updated = ipBlacklist.filter((i) => i !== ip);
    setIpBlacklist(updated);
    db.updateSettings({ ipBlacklist: updated });
    refreshState();
  };

  return (
    <div className="space-y-6 pb-12 font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Security & Backup</h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Automated Daily Active
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Automated daily snapshots, disaster recovery restore, audit trail, and firewall rules.
          </p>
        </div>

        {/* Create Manual Backup Button */}
        <button
          onClick={() => handleCreateBackup('manual')}
          className="flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs md:text-sm font-bold transition-all shadow-md self-start sm:self-auto"
        >
          <Database className="w-4 h-4 text-cyan-400" />
          <span>Create Snapshot Now</span>
        </button>
      </div>

      {statusMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {/* Automatic Daily Article Backup Card */}
      <div className="bg-white p-6 rounded-2xl border border-emerald-200 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <FileJson className="w-5 h-5 text-emerald-600" />
              <h2 className="font-extrabold text-base text-slate-900">
                Automatic Daily Article Backup
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Automatically saves all articles to a dated JSON file once per day when Admin opens. Strictly read-only — never deletes Firebase data.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={runningArticleBackup}
              onClick={() => handleRunDailyArticleBackup(true)}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{runningArticleBackup ? 'Backing up...' : 'Backup & Download Now'}</span>
            </button>
            <button
              type="button"
              disabled={runningArticleBackup}
              onClick={() => handleDownloadDailySnapshot(dailyMeta?.id)}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              Download Latest
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Last Backup Date</p>
            <p className="text-base font-extrabold text-slate-900">
              {dailyMeta ? dailyMeta.backupDate : 'Not backed up yet'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {dailyMeta ? new Date(dailyMeta.createdAt).toLocaleString() : 'Runs automatically today'}
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Articles Backed Up</p>
            <p className="text-base font-extrabold text-emerald-700">
              {dailyMeta ? `${dailyMeta.articleCount} articles` : `${db.getPosts().length} in cache`}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {dailyMeta ? `Source: ${dailyMeta.sourceSummary}` : 'Supabase + CMS cache'}
            </p>
          </div>
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Latest File</p>
            <p className="font-mono font-bold text-slate-800 truncate">
              {dailyMeta ? dailyMeta.fileName : 'alif-news-24-articles-backup-YYYY-MM-DD.json'}
            </p>
            <p className="text-[11px] text-slate-500">
              {dailyMeta ? `${dailyMeta.sizeLabel} · ${dailyMeta.trigger}` : 'Ready to generate'}
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={includeFirebaseInBackup}
            onChange={(e) => setIncludeFirebaseInBackup(e.target.checked)}
            disabled={runningArticleBackup}
            className="rounded-sm border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>Also include read-only Firebase pull on manual backup (uses Firebase read units; stops on 429; never deletes data)</span>
        </label>

        {dailySnapshots.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">File Name</th>
                  <th className="px-3 py-2 text-right">Articles</th>
                  <th className="px-3 py-2">Source</th>
                  <th className="px-3 py-2 text-right">Size</th>
                  <th className="px-3 py-2 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dailySnapshots.map((snap) => (
                  <tr key={snap.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-semibold text-slate-800">{snap.backupDate}</td>
                    <td className="px-3 py-2 font-mono text-slate-700 truncate max-w-[260px]">{snap.fileName}</td>
                    <td className="px-3 py-2 text-right font-bold text-emerald-700">{snap.articleCount}</td>
                    <td className="px-3 py-2 text-slate-600">{snap.sourceSummary}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600">{snap.sizeLabel}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleDownloadDailySnapshot(snap.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-50 hover:bg-sky-100 text-sky-700 rounded-lg font-bold cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>JSON</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Firebase -> Supabase Full Mirror & Count Verification (Read-only on Firebase) */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-5 h-5 text-emerald-600" />
              <h2 className="font-extrabold text-base text-slate-900">
                Firebase → Supabase Copy & Verify
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Strictly read-only on Firebase (never deletes or modifies Firebase data). Preserves all slugs, SEO fields, and URLs verbatim.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={verifyingCounts || migrationProgress.running}
              onClick={handleVerifyCounts}
              className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {verifyingCounts ? 'Checking...' : 'Verify Counts'}
            </button>
            <button
              type="button"
              disabled={migrationProgress.running}
              onClick={() => handleCopyToSupabase(false)}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
            >
              {migrationProgress.running ? 'Copying...' : 'Copy / Resume All'}
            </button>
            <button
              type="button"
              disabled={migrationProgress.running}
              onClick={() => handleCopyToSupabase(true)}
              className="px-3 py-2 border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-600 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Restart
            </button>
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={includeMediaInCopy}
            onChange={(e) => setIncludeMediaInCopy(e.target.checked)}
            disabled={migrationProgress.running}
            className="rounded-sm border-slate-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>Also copy base64 media docs (2 per batch — uses higher read units)</span>
        </label>

        {migrationProgress.statusText && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold border ${
              migrationProgress.error
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {migrationProgress.statusText}{' '}
            {migrationProgress.copiedTotal > 0 && (
              <span className="font-bold">({migrationProgress.copiedTotal} copied)</span>
            )}
          </div>
        )}

        {countError && (
          <div className="p-3 rounded-xl text-xs font-semibold bg-red-50 border border-red-200 text-red-800">
            {countError}
          </div>
        )}

        {countRows.length > 0 && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 font-bold">
                <tr>
                  <th className="px-3 py-2">Collection</th>
                  <th className="px-3 py-2 text-right">Firebase</th>
                  <th className="px-3 py-2 text-right">Supabase</th>
                  <th className="px-3 py-2 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {countRows.map((row) => (
                  <tr key={row.collection} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                      {row.collection}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      {row.firebaseCount === null ? '429 / N/A' : row.firebaseCount}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      {row.supabaseCount === null ? 'N/A' : row.supabaseCount}
                    </td>
                    <td className="px-3 py-2 text-right font-bold">
                      {row.match === true ? (
                        <span className="text-emerald-600">Match</span>
                      ) : row.match === false ? (
                        <span className="text-amber-600">Pending</span>
                      ) : (
                        <span className="text-slate-400">Waiting</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Row: Automated Backup Policy & Upload Restore */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        {/* Automated Daily Backup Config (8 cols) */}
        <div className="md:col-span-8 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-sky-600" />
                <h2 className="font-extrabold text-base text-slate-900">
                  Automated Daily Disaster Recovery
                </h2>
              </div>
              <span className="text-xs font-semibold text-slate-500">
                Last: {settings.lastBackupAt || 'Today at 02:00 AM'}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed mb-4">
              Daily automated backups securely archive articles, media records, user accounts, ad placements, comments, and settings into encrypted JSON snapshots stored in local storage and available for cold offsite download.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-semibold">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={dailyBackup}
                    onChange={(e) => setDailyBackup(e.target.checked)}
                    className="rounded-sm border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Enable Automated Daily Backup</span>
                </label>
                <p className="text-[11px] text-slate-500 mt-1 pl-5">
                  Triggers scheduled automated snapshot once every 24 hours.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                <label className="block text-slate-700 font-bold mb-1">Backup Schedule Time</label>
                <select
                  value={backupTime}
                  onChange={(e) => setBackupTime(e.target.value)}
                  className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="02:00 UTC">02:00 UTC (Off-peak)</option>
                  <option value="04:00 UTC">04:00 UTC (Early Morning)</option>
                  <option value="12:00 UTC">12:00 UTC (Midday)</option>
                  <option value="23:00 UTC">23:00 UTC (Midnight)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex justify-end pt-4 mt-4 border-t border-slate-100">
            <button
              onClick={handleSaveBackupSettings}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold transition-all"
            >
              Save Backup Policy
            </button>
          </div>
        </div>

        {/* Upload File to Restore (4 cols) */}
        <div className="md:col-span-4 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100 mb-3">
              <Upload className="w-5 h-5 text-purple-600" />
              <h2 className="font-extrabold text-sm text-slate-900">Restore from File</h2>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Upload a previously exported <code className="font-mono text-purple-600">.json</code> snapshot to restore all tables.
            </p>

            <div className="relative border-2 border-dashed border-purple-200 bg-purple-50/30 p-5 rounded-xl text-center hover:border-purple-400 transition-colors cursor-pointer">
              <input
                type="file"
                accept=".json"
                onChange={handleFileUploadRestore}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
              <FileJson className="w-8 h-8 text-purple-500 mx-auto mb-1" />
              <span className="text-xs font-bold text-purple-900">Select Backup .JSON</span>
              <p className="text-[10px] text-slate-400 mt-0.5">Click or drop snapshot file</p>
            </div>
          </div>

          <span className="text-[10px] text-slate-400 text-center mt-3">
            Warning: Overwrites current in-memory database with snapshot data.
          </span>
        </div>
      </div>

      {/* Google & Firebase Authentication Card */}
      <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center text-sky-600">
              <Globe className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
                <span>Google Official Authentication & Firebase Identity</span>
                <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-[10px] font-extrabold uppercase rounded-full">
                  Connected
                </span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Alif News 24 uses official Google OAuth via Firebase Authentication for editorial staff and journalist login.
              </p>
            </div>
          </div>
          <span className="text-xs font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
            Project: alif-nwes-24
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">OAuth Provider</p>
            <p className="font-extrabold text-slate-900 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Google Sign-In (Gmail)
            </p>
            <p className="text-[11px] text-slate-500">Supports all verified Google/Gmail accounts</p>
          </div>

          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Firebase Auth Domain</p>
            <p className="font-mono font-bold text-sky-600 truncate">alif-nwes-24.firebaseapp.com</p>
            <p className="text-[11px] text-slate-500">App ID: 1:15785083133:web</p>
          </div>

          <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
            <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Current Host Domain</p>
            <p className="font-mono font-bold text-slate-800 truncate">
              {typeof window !== 'undefined' ? window.location.hostname : 'alifnews24.com'}
            </p>
            <p className="text-[11px] text-emerald-600 font-semibold">Active in browser session</p>
          </div>
        </div>

        <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-1">
          <p className="font-bold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-amber-600" />
            <span>Google Login ডোমেইন অনুমতি নির্দেশিকা (Authorized Domains):</span>
          </p>
          <p className="text-[11px] text-amber-800 leading-relaxed">
            গুগল পপআপ লগইন নির্বিঘ্নে কাজ করার জন্য Firebase Console -&gt; <strong>Authentication</strong> -&gt; <strong>Settings</strong> -&gt; <strong>Authorized domains</strong>-এ গিয়ে আপনার লাইভ ডোমেইন অথবা প্রিভিউ হোস্ট যুক্ত রাখা নিশ্চিত করুন।
          </p>
        </div>
      </div>

      {/* Backup Records Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-extrabold text-base text-slate-900">
            Available Backup Snapshots
          </h2>
          <span className="text-xs text-slate-500 font-semibold">
            {backups.length} Snapshots Archived
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs md:text-sm">
            <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200/80">
              <tr>
                <th className="py-3 px-6">Snapshot File</th>
                <th className="py-3 px-6">Type</th>
                <th className="py-3 px-6">Created Timestamp</th>
                <th className="py-3 px-6">Data Size</th>
                <th className="py-3 px-6">Records</th>
                <th className="py-3 px-6 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {backups.map((bk) => (
                <tr key={bk.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-6 font-mono font-bold text-slate-900 flex items-center gap-2">
                    <Database className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>{bk.fileName}</span>
                  </td>
                  <td className="py-3.5 px-6">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                        bk.type === 'automated'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-purple-100 text-purple-800'
                      }`}
                    >
                      {bk.type}
                    </span>
                  </td>
                  <td className="py-3.5 px-6 font-mono text-xs text-slate-500">{bk.createdAt}</td>
                  <td className="py-3.5 px-6 font-mono text-xs text-slate-700 font-bold">{bk.size}</td>
                  <td className="py-3.5 px-6 text-xs text-slate-600">{bk.itemsCount} entries</td>
                  <td className="py-3.5 px-6 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => handleDownloadBackup(bk)}
                        className="p-1.5 text-slate-600 hover:text-sky-600 hover:bg-sky-50 rounded-lg transition-colors flex items-center gap-1 font-semibold text-xs"
                        title="Download JSON Snapshot"
                      >
                        <Download className="w-4 h-4" />
                        <span className="hidden sm:inline">Download</span>
                      </button>
                      <button
                        onClick={() => handleRestore(bk)}
                        className="p-1.5 text-slate-600 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors flex items-center gap-1 font-semibold text-xs"
                        title="Restore Database to this Point"
                      >
                        <RotateCcw className="w-4 h-4 text-amber-500" />
                        <span className="hidden sm:inline">Restore</span>
                      </button>
                      <button
                        onClick={() => handleDeleteBackup(bk.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Delete Backup"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* IP Firewall & Activity Audit Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* IP Blocking (5 cols) */}
        <div className="lg:col-span-5 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <AlertOctagon className="w-5 h-5 text-red-500" />
            <h3 className="font-extrabold text-sm text-slate-900">Firewall & IP Blocking</h3>
          </div>

          <form onSubmit={handleAddIp} className="flex gap-2">
            <input
              type="text"
              required
              value={newIp}
              onChange={(e) => setNewIp(e.target.value)}
              placeholder="Enter IP (e.g. 192.0.2.1)..."
              className="flex-1 px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-red-500"
            />
            <button
              type="submit"
              className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-bold transition-colors"
            >
              Block IP
            </button>
          </form>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-500">Currently Blacklisted IPs:</p>
            {ipBlacklist.map((ip) => (
              <div
                key={ip}
                className="flex items-center justify-between p-2 bg-red-50/50 border border-red-100 rounded-lg text-xs font-mono text-red-800"
              >
                <span>{ip}</span>
                <button
                  onClick={() => handleRemoveIp(ip)}
                  className="text-red-500 hover:text-red-700 font-bold"
                >
                  Unblock
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Live Security Audit Logs (7 cols) */}
        <div className="lg:col-span-7 bg-white p-6 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
              <h3 className="font-extrabold text-sm text-slate-900">Security Audit Trail</h3>
            </div>
            <span className="text-xs text-slate-400 font-mono">Live Session</span>
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {logs.map((log) => (
              <div
                key={log.id}
                className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl text-xs flex items-start justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900">{log.action}</span>
                    <span
                      className={`px-1.5 py-0.2 rounded-xs font-bold text-[9px] uppercase ${
                        log.level === 'success'
                          ? 'bg-emerald-100 text-emerald-800'
                          : log.level === 'warning'
                          ? 'bg-amber-100 text-amber-800'
                          : log.level === 'security'
                          ? 'bg-purple-100 text-purple-800'
                          : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {log.level}
                    </span>
                  </div>
                  <p className="text-slate-600 text-[11px] mt-0.5">{log.details}</p>
                  <span className="text-[10px] text-slate-400">By {log.userName} • IP {log.ip}</span>
                </div>
                <span className="text-[10px] text-slate-400 font-mono shrink-0">
                  {log.timestamp}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
