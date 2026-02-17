
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, 
  ComposedChart, Line, PieChart, Pie, Cell, LineChart, LabelList
} from 'recharts';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { MOCK_SPRINTS } from './constants';
import { SprintData, AnalysisResponse } from './types';
import { generateExecutiveInsights, generateExecutiveNarrative, ExecutiveNarrative } from './services/geminiService';
import { StatCard } from './components/StatCard';
import { InsightSection } from './components/AIInsights';

const COLORS = {
  completed: '#4f46e5',
  committed: '#94a3b8', // Gray for Initial
  final: '#3b82f6',     // Blue for Final
  trend: '#f59e0b',
  carryover: '#ec4899',
  project: '#4f46e5',
  nonProject: '#10b981',
  unmapped: '#64748b',
  increase: '#10b981',  // Green for Increase
  decrease: '#ef4444',  // Red for Decrease
  lead: '#8b5cf6',
  cycle: '#ec4899'
};

type ViewState = 'dashboard' | 'analysis' | 'sources' | 'rows' | 'utility';

interface StagedFile {
  id: string;
  name: string;
  headers: string[];
  rows: any[];
}

interface PortfolioGoals {
  targetCompletionRate: number;
  targetMaxLeadTime: number;
  targetMaxCycleTime: number;
}

const SPRINT_DATA_FIELDS = [
  { key: 'sprintName', label: 'Sprint Name', required: true, desc: 'Unique identifier for the cycle' },
  { key: 'teamName', label: 'Team Name', required: true, desc: 'Assigned squad name' },
  { key: 'committedSP', label: 'Committed Points (before start of Sprint)', required: true, desc: 'Initial Planned Story Points' },
  { key: 'finalCommittedSP', label: 'Story Points Committed (at end of sprint)', required: false, desc: 'Total points in scope when sprint finished' },
  { key: 'completedSP', label: 'Delivered Points', required: true, desc: 'Delivered Story Points' },
  { key: 'scopeIncreaseSP', label: 'Scope Increase', required: false, desc: 'Points added mid-sprint' },
  { key: 'scopeDecreaseSP', label: 'Scope Decrease', required: false, desc: 'Points removed mid-sprint' },
  { key: 'carryoverSP', label: 'Carryover', required: false, desc: 'Points moved to next cycle' },
  { key: 'newSP', label: 'New Work', required: false, desc: 'Points from new strategic items' },
  { key: 'averageLeadTimeDays', label: 'Lead Time (Days)', required: false, desc: 'Days from backlog to done' },
  { key: 'averageCycleTimeDays', label: 'Cycle Time (Days)', required: false, desc: 'Days from start to done' },
  { key: 'projectWorkSP', label: 'Project Work', required: false, desc: 'Strategic allocation' },
  { key: 'nonProjectWorkSP', label: 'Support Work', required: false, desc: 'Support/Bug allocation' },
  { key: 'unmappedWorkSP', label: 'Un Mapped Work', required: false, desc: 'Uncategorized work allocation' },
];

const getHeaderStyles = (key: string) => {
  if (['sprintName', 'teamName'].includes(key)) return 'bg-slate-50 text-slate-500 border-slate-200';
  if (['committedSP', 'finalCommittedSP', 'completedSP', 'scopeIncreaseSP', 'scopeDecreaseSP', 'carryoverSP', 'newSP'].includes(key)) return 'bg-indigo-50 text-indigo-600 border-indigo-100';
  if (['averageLeadTimeDays', 'averageCycleTimeDays'].includes(key)) return 'bg-rose-50 text-rose-600 border-rose-100';
  if (['projectWorkSP', 'nonProjectWorkSP', 'unmappedWorkSP'].includes(key)) return 'bg-emerald-50 text-emerald-600 border-emerald-100';
  return 'bg-slate-50 text-slate-500 border-slate-200';
};

const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ViewState>('dashboard');
  const [sprintData, setSprintData] = useState<SprintData[]>(MOCK_SPRINTS);
  const [selectedTeam, setSelectedTeam] = useState<string>('All Teams');
  const [analysis, setAnalysis] = useState<AnalysisResponse>({ dataInsights: [], predictiveInsights: [] });
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [fieldMappings, setFieldMappings] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportContainerRef = useRef<HTMLDivElement>(null);

  const [portfolioGoals, setPortfolioGoals] = useState<PortfolioGoals>({
    targetCompletionRate: 85,
    targetMaxLeadTime: 15,
    targetMaxCycleTime: 7
  });
  const [healthAudit, setHealthAudit] = useState<{ type: string; message: string; severity: 'high' | 'low' }[]>([]);
  const [teamToDelete, setTeamToDelete] = useState<string>('');
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);

  // Row Editing and Selection State
  const [rowsViewMode, setRowsViewMode] = useState<'aggregated' | 'detailed'>('aggregated');
  const [editingCell, setEditingCell] = useState<{ id: string; field: string } | null>(null);
  const [editValue, setEditValue] = useState<string>('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewDetailRow, setViewDetailRow] = useState<any | null>(null);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{ type: 'single' | 'bulk', data: any } | null>(null);

  const teams = useMemo(() => {
    const uniqueTeams = Array.from(new Set(sprintData.map(s => s.teamName)));
    return ['All Teams', ...uniqueTeams.sort()];
  }, [sprintData]);

  const filteredSprintData = useMemo(() => {
    if (selectedTeam === 'All Teams') return sprintData;
    return sprintData.filter(s => s.teamName === selectedTeam);
  }, [sprintData, selectedTeam]);

  const chartData = useMemo(() => {
    const aggregated: Record<string, any> = {};
    filteredSprintData.forEach(s => {
      const key = s.sprintName;
      if (!aggregated[key]) {
        aggregated[key] = { 
          ...s, 
          count: 1,
          teamsList: new Set([s.teamName])
        };
      } else {
        aggregated[key].committedSP += s.committedSP;
        aggregated[key].finalCommittedSP += (s.finalCommittedSP || (s.committedSP + s.scopeIncreaseSP - s.scopeDecreaseSP));
        aggregated[key].completedSP += s.completedSP;
        aggregated[key].scopeIncreaseSP += s.scopeIncreaseSP;
        aggregated[key].scopeDecreaseSP += s.scopeDecreaseSP;
        aggregated[key].carryoverSP += s.carryoverSP;
        aggregated[key].newSP += s.newSP;
        aggregated[key].averageLeadTimeDays += s.averageLeadTimeDays;
        aggregated[key].averageCycleTimeDays += s.averageCycleTimeDays;
        aggregated[key].projectWorkSP += s.projectWorkSP;
        aggregated[key].nonProjectWorkSP += s.nonProjectWorkSP;
        aggregated[key].unmappedWorkSP += (s.unmappedWorkSP || 0);
        aggregated[key].count += 1;
        aggregated[key].teamsList.add(s.teamName);
      }
    });

    return Object.values(aggregated).map(item => {
      const uniqueTeams = Array.from(item.teamsList as Set<string>);
      return {
        ...item,
        teamName: uniqueTeams.length > 1 ? `Multiple (${uniqueTeams.length})` : uniqueTeams[0],
        finalCommitment: item.finalCommittedSP || (item.committedSP + item.scopeIncreaseSP - item.scopeDecreaseSP),
        averageLeadTimeDays: item.averageLeadTimeDays / item.count,
        averageCycleTimeDays: item.averageCycleTimeDays / item.count,
      };
    }).sort((a, b) => a.sprintName.localeCompare(b.sprintName));
  }, [filteredSprintData]);

  const metrics = useMemo(() => {
    const totalSprints = chartData.length;
    if (totalSprints === 0) return { avgCompletionRate: 0, avgCarryoverPercent: 0, totalCarryoverSP: 0, avgLeadTime: 0, avgCycleTime: 0, avgScopeVariance: 0 };
    
    const avgCompletionRate = chartData.reduce((acc, s) => acc + (s.completedSP / Math.max(1, s.finalCommitment)), 0) / totalSprints * 100;
    const avgCarryoverPercent = chartData.reduce((acc, s) => acc + (s.carryoverSP / Math.max(1, s.committedSP)), 0) / totalSprints * 100;
    const totalCarryoverSP = chartData.reduce((acc, s) => acc + s.carryoverSP, 0);
    const avgLeadTime = chartData.reduce((acc, s) => acc + s.averageLeadTimeDays, 0) / totalSprints;
    const avgCycleTime = chartData.reduce((acc, s) => acc + s.averageCycleTimeDays, 0) / totalSprints;
    
    const totalVariance = chartData.reduce((acc, s) => {
      const variance = s.committedSP > 0 ? (Math.abs(s.finalCommitment - s.committedSP) / s.committedSP) : 0;
      return acc + variance;
    }, 0);
    const avgScopeVariance = (totalVariance / totalSprints) * 100;

    return { avgCompletionRate, avgCarryoverPercent, totalCarryoverSP, avgLeadTime, avgCycleTime, avgScopeVariance };
  }, [chartData]);

  // Handle Selection
  const currentViewData = rowsViewMode === 'aggregated' ? chartData : filteredSprintData;
  const toggleSelectAll = () => {
    if (selectedIds.size === currentViewData.length) {
      setSelectedIds(new Set());
    } else {
      const allIds = new Set(currentViewData.map(d => rowsViewMode === 'aggregated' ? d.sprintName : d.sprintId));
      setSelectedIds(allIds);
    }
  };

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const executeDelete = () => {
    if (!deleteConfirmTarget) return;

    if (deleteConfirmTarget.type === 'bulk') {
      const targets = deleteConfirmTarget.data as Set<string>;
      setSprintData(prev => prev.filter(s => {
        const key = rowsViewMode === 'aggregated' ? s.sprintName : s.sprintId;
        return !targets.has(key);
      }));
      setSelectedIds(new Set());
    } else {
      const row = deleteConfirmTarget.data;
      const key = rowsViewMode === 'aggregated' ? row.sprintName : row.sprintId;
      setSprintData(prev => prev.filter(s => {
        const itemKey = rowsViewMode === 'aggregated' ? s.sprintName : s.sprintId;
        return itemKey !== key;
      }));
      const nextSelected = new Set(selectedIds);
      nextSelected.delete(key);
      setSelectedIds(nextSelected);
    }

    setDeleteConfirmTarget(null);
  };

  // Reset selection when view mode changes
  useEffect(() => {
    setSelectedIds(new Set());
  }, [rowsViewMode, activeView, selectedTeam]);

  const handleGenerateInsights = async () => {
    if (filteredSprintData.length === 0) return;
    setLoadingInsights(true);
    setGenError(null);
    try {
      const insightsData = await generateExecutiveInsights(filteredSprintData);
      setAnalysis(insightsData);
    } catch (err: any) {
      console.error("AI Generation Error:", err);
      let msg = "The AI engine is currently experiencing high demand.";
      if (JSON.stringify(err).includes("429") || JSON.stringify(err).includes("RESOURCE_EXHAUSTED") || JSON.stringify(err).includes("QUOTA")) {
        msg = "Portfolio quota exceeded. Please wait a few moments or try again tomorrow.";
      }
      setGenError(msg);
    } finally {
      setLoadingInsights(false);
    }
  };

  const exportMasterData = () => {
    const ws = XLSX.utils.json_to_sheet(sprintData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MasterPortfolioData");
    XLSX.writeFile(wb, `Portfolio_Master_Ledger_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  const runHealthCheck = () => {
    const issues: { type: string; message: string; severity: 'high' | 'low' }[] = [];
    sprintData.forEach(s => {
      if (s.committedSP === 0) {
        issues.push({ type: 'Zero Capacity', message: `${s.teamName} - ${s.sprintName} has 0 committed points.`, severity: 'high' });
      }
      if (s.averageLeadTimeDays > portfolioGoals.targetMaxLeadTime) {
        issues.push({ type: 'Flow Bottleneck', message: `${s.teamName} lead time (${s.averageLeadTimeDays.toFixed(1)}d) exceeds ${portfolioGoals.targetMaxLeadTime}d threshold.`, severity: 'low' });
      }
      if (s.completedSP > s.committedSP * 2 && s.committedSP > 0) {
        issues.push({ type: 'Data Anomaly', message: `${s.teamName} delivered >200% of commitment. Verify intake mappings.`, severity: 'high' });
      }
      if (s.carryoverSP > s.committedSP && s.committedSP > 0) {
        issues.push({ type: 'Planning Risk', message: `${s.teamName} carryover exceeds total commitment in ${s.sprintName}.`, severity: 'high' });
      }
    });
    setHealthAudit(issues);
  };

  const startEditing = (id: string, field: string, initialValue: any) => {
    setEditingCell({ id, field });
    setEditValue(String(initialValue));
  };

  const saveEdit = () => {
    if (!editingCell) return;
    const { id, field } = editingCell;
    
    setSprintData(prev => prev.map(s => {
      if (s.sprintId === id) {
        const value = isNaN(Number(editValue)) ? editValue : Number(editValue);
        return { ...s, [field]: value };
      }
      return s;
    }));
    
    setEditingCell(null);
  };

  const sanitizeTeamNames = () => {
    setSprintData(prev => prev.map(s => ({
      ...s,
      teamName: s.teamName.trim().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
    })));
  };

  const handleMappingChange = (key: string, value: string) => {
    setFieldMappings(prev => ({ ...prev, [key]: value }));
  };

  const commitIntake = () => {
    if (!stagedFiles.length) return;
    const newSprints: SprintData[] = [];
    stagedFiles.forEach((file: StagedFile) => {
      file.rows.forEach((row: any, idx: number) => {
        const initialCommitted = Number(row[fieldMappings['committedSP']] || 0);
        const scopeInc = Number(row[fieldMappings['scopeIncreaseSP']] || 0);
        const scopeDec = Number(row[fieldMappings['scopeDecreaseSP']] || 0);
        const mappedFinalCommitted = row[fieldMappings['finalCommittedSP']];
        
        newSprints.push({
          sprintId: `${file.id}-${idx}`,
          sprintName: String(row[fieldMappings['sprintName']] || `Sprint ${idx + 1}`),
          teamName: String(row[fieldMappings['teamName']] || file.name.split('.')[0]),
          committedStories: 0,
          completedStories: 0,
          committedSP: initialCommitted,
          finalCommittedSP: mappedFinalCommitted !== undefined ? Number(mappedFinalCommitted) : (initialCommitted + scopeInc - scopeDec),
          completedSP: Number(row[fieldMappings['completedSP']] || 0),
          scopeIncreaseSP: scopeInc,
          scopeDecreaseSP: scopeDec,
          carryoverSP: Number(row[fieldMappings['carryoverSP']] || 0),
          newSP: Number(row[fieldMappings['newSP']] || 0),
          averageLeadTimeDays: Number(row[fieldMappings['averageLeadTimeDays']] || 0),
          averageCycleTimeDays: Number(row[fieldMappings['averageCycleTimeDays']] || 0),
          projectWorkSP: Number(row[fieldMappings['projectWorkSP']] || 0),
          nonProjectWorkSP: Number(row[fieldMappings['nonProjectWorkSP']] || 0),
          unmappedWorkSP: Number(row[fieldMappings['unmappedWorkSP']] || 0),
          startDate: '',
          endDate: ''
        });
      });
    });
    setSprintData(prev => [...prev, ...newSprints]);
    setStagedFiles([]);
    setActiveView('dashboard');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    const files = Array.from(fileList);
    files.forEach((file: File) => {
      const reader = new FileReader();
      reader.onload = (evt: ProgressEvent<FileReader>) => {
        const bstr = evt.target?.result;
        if (typeof bstr !== 'string' && !(bstr instanceof ArrayBuffer)) return;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws, { header: 1 });
        const headers = (data[0] as string[]) || [];
        const rows = XLSX.utils.sheet_to_json(ws) as any[];
        setStagedFiles(prev => [...prev, {
          id: Math.random().toString(36).substr(2, 9),
          name: file.name,
          headers,
          rows
        }]);
      };
      reader.readAsBinaryString(file);
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleExportPDF = async () => {
    if (!exportContainerRef.current) return;
    setIsExporting(true);
    try {
      const canvas = await html2canvas(exportContainerRef.current, { scale: 2 });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      pdf.addImage(imgData, 'PNG', 0, 0, 210, (canvas.height * 210) / canvas.width);
      pdf.save(`Portfolio_Executive_Report_${new Date().toISOString().split('T')[0]}.pdf`);
    } finally { setIsExporting(false); }
  };

  const handlePurgeGlobalWorkspace = () => {
    setSprintData([]);
    setStagedFiles([]);
    setFieldMappings({});
    setAnalysis({ dataInsights: [], predictiveInsights: [] });
    setGenError(null);
    setSelectedTeam('All Teams');
    setShowPurgeConfirm(false);
    setActiveView('dashboard');
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] flex flex-row font-sans relative text-slate-900">
      {/* Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-6 bg-slate-900/70 backdrop-blur-md animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] p-10 max-w-md w-full shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200">
            <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center text-3xl mb-6">🗑️</div>
            <h3 className="text-2xl font-black text-slate-900 mb-2">Confirm Deletion?</h3>
            <p className="text-slate-500 text-sm leading-relaxed mb-8">
              {deleteConfirmTarget.type === 'bulk' 
                ? `You are about to permanently delete ${deleteConfirmTarget.data.size} selected items from the portfolio workspace. This cannot be undone.`
                : `You are about to permanently delete the record for "${deleteConfirmTarget.data.sprintName}" from the portfolio workspace. This cannot be undone.`}
            </p>
            <div className="flex gap-4">
              <button 
                onClick={() => setDeleteConfirmTarget(null)}
                className="flex-grow py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-black rounded-2xl transition-all"
              >
                Cancel
              </button>
              <button 
                onClick={executeDelete}
                className="flex-grow py-4 bg-rose-600 hover:bg-rose-700 text-white text-sm font-black rounded-2xl shadow-lg shadow-rose-200 transition-all"
              >
                Delete Forever
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {viewDetailRow && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] p-10 max-w-2xl w-full shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200 overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-start mb-8">
              <div>
                <h3 className="text-2xl font-black text-slate-900">Record Deep Dive</h3>
                <p className="text-indigo-600 font-bold text-sm">{viewDetailRow.sprintName} • {viewDetailRow.teamName}</p>
              </div>
              <button onClick={() => setViewDetailRow(null)} className="w-10 h-10 bg-slate-100 hover:bg-slate-200 rounded-full flex items-center justify-center text-slate-500 transition-colors">✕</button>
            </div>
            <div className="flex-grow overflow-y-auto pr-2 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                {SPRINT_DATA_FIELDS.map(f => (
                  <div key={f.key} className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{f.label}</p>
                    <p className="text-sm font-bold text-slate-800">
                      {typeof viewDetailRow[f.key] === 'number' ? (viewDetailRow[f.key] as number).toFixed(2) : String(viewDetailRow[f.key] || 'N/A')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-8 pt-6 border-t border-slate-100 flex justify-end">
              <button onClick={() => setViewDetailRow(null)} className="px-8 py-3 bg-slate-900 text-white font-black rounded-xl hover:bg-slate-800 transition-all">Close Viewer</button>
            </div>
          </div>
        </div>
      )}

      {/* Purge Confirmation Modal */}
      {showPurgeConfirm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] p-10 max-w-md w-full shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200">
            <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-2xl flex items-center justify-center text-3xl mb-6">⚠️</div>
            <h3 className="text-2xl font-black text-slate-900 mb-2">Purge Workspace?</h3>
            <p className="text-slate-500 text-sm leading-relaxed mb-8">
              This will permanently delete <span className="font-bold text-slate-900">ALL</span> portfolio data, including sample benchmarks and any custom uploaded datasets. This action cannot be undone.
            </p>
            <div className="flex gap-4">
              <button 
                onClick={() => setShowPurgeConfirm(false)}
                className="flex-grow py-4 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-black rounded-2xl transition-all"
              >
                Cancel
              </button>
              <button 
                onClick={handlePurgeGlobalWorkspace}
                className="flex-grow py-4 bg-rose-600 hover:bg-rose-700 text-white text-sm font-black rounded-2xl shadow-lg shadow-rose-200 transition-all"
              >
                Confirm Purge
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="w-64 bg-slate-900 text-slate-300 h-screen sticky top-0 flex flex-col p-6 shadow-2xl z-20 shrink-0">
        <div className="mb-10">
          <h2 className="text-white font-bold text-xl flex items-center gap-2">
            <div className="w-8 h-8 bg-indigo-500 rounded-lg flex items-center justify-center"><span className="text-white text-xs font-black">FV</span></div>
            Final Version
          </h2>
          <p className="text-[10px] text-slate-500 uppercase font-bold mt-1 tracking-widest">Global Portfolio</p>
        </div>
        <ul className="space-y-2 flex-grow">
          {(['dashboard', 'analysis', 'sources', 'rows', 'utility'] as const).map((view) => (
            <li key={view}>
              <button onClick={() => setActiveView(view)} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeView === view ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20' : 'hover:bg-slate-800 text-slate-400'}`}>
                <span className="font-medium text-sm capitalize">{view}</span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-auto pt-6 border-t border-slate-800">
           <button onClick={handleExportPDF} disabled={isExporting} className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-white text-xs font-black rounded-xl active:scale-95 transition-all flex items-center justify-center gap-2 shadow-inner">
              {isExporting ? 'Generating...' : 'Export PDF'}
            </button>
        </div>
      </nav>

      <div className="flex-grow min-h-screen flex flex-col overflow-hidden" ref={exportContainerRef}>
        <header className="bg-white border-b border-slate-200 px-10 py-6 sticky top-0 z-10 shadow-sm flex items-center justify-between">
          <div className="flex items-center gap-8">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 capitalize">{activeView} Overview</h1>
              <p className="text-xs text-slate-400 font-medium">Global Portfolio View</p>
            </div>
            <div className="h-10 w-[1px] bg-slate-200"></div>
            <div className="flex flex-col">
              <label className="text-[10px] font-black text-indigo-600 uppercase tracking-widest mb-1">Horizon Filter</label>
              <select value={selectedTeam} onChange={(e) => setSelectedTeam(e.target.value)} className="bg-slate-50 border border-slate-200 text-slate-700 text-sm font-bold rounded-lg px-4 py-2 outline-none focus:ring-2 focus:ring-indigo-500 transition-all cursor-pointer min-w-[180px]">
                {teams.map(team => <option key={team} value={team}>{team}</option>)}
              </select>
            </div>
          </div>
          <div className="text-right">
             <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Portfolio Size</p>
             <p className="text-sm font-black text-indigo-600">{chartData.length} active cycles</p>
          </div>
        </header>

        <main className="p-10 flex-grow max-w-[1400px] w-full mx-auto overflow-y-auto pb-20">
          {activeView === 'dashboard' && (
            <div className="space-y-10 animate-in fade-in duration-500">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <StatCard 
                  label="Avg. Completion Rate" 
                  value={`${metrics.avgCompletionRate.toFixed(1)}%`} 
                  subValue={metrics.avgCompletionRate < portfolioGoals.targetCompletionRate ? `Target: ${portfolioGoals.targetCompletionRate}%` : "Benchmark Met"} 
                  trend={metrics.avgCompletionRate < portfolioGoals.targetCompletionRate ? "down" : "up"} 
                />
                <StatCard label="Carryover (Avg)" value={`${metrics.avgCarryoverPercent.toFixed(1)}%`} subValue={`${metrics.totalCarryoverSP} SP total`} trend="down" />
                <StatCard 
                  label="Avg. Lead Time" 
                  value={`${metrics.avgLeadTime.toFixed(1)}d`} 
                  subValue={metrics.avgLeadTime > portfolioGoals.targetMaxLeadTime ? `Exceeds Target` : "Inside Target"} 
                  trend={metrics.avgLeadTime > portfolioGoals.targetMaxLeadTime ? "down" : "up"}
                />
                <StatCard label="Avg. Cycle Time" value={`${metrics.avgCycleTime.toFixed(1)}d`} subValue="Execution Phase" />
              </div>

              <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                <h3 className="text-lg font-bold text-slate-800 mb-8 px-2">Sprint Velocity & Capacity</h3>
                <div className="h-[400px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 35, right: 30, left: 20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="sprintName" axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#94a3b8'}} dy={10} />
                      <YAxis axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#94a3b8'}} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} />
                      <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
                      <Legend verticalAlign="bottom" height={36}/>
                      <Bar name="Initial Commitment" dataKey="committedSP" fill={COLORS.committed} radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="committedSP" position="top" fill="#64748b" fontSize={10} fontWeight="bold" offset={10} />
                      </Bar>
                      <Bar name="Delivered Points" dataKey="completedSP" fill={COLORS.completed} radius={[4, 4, 0, 0]}>
                        <LabelList dataKey="completedSP" position="top" fill="#64748b" fontSize={10} fontWeight="bold" offset={10} />
                      </Bar>
                      <Line name="Velocity Trend" type="monotone" dataKey="completedSP" stroke={COLORS.trend} strokeWidth={3} dot={{ r: 4 }} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                  <div className="flex justify-between items-start mb-10">
                    <h3 className="text-lg font-bold text-slate-800">New vs Carryover</h3>
                  </div>
                  <div className="h-[350px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ left: 10, right: 30, top: 40, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="sprintName" axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#64748b'}} />
                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#64748b'}} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} />
                        <Tooltip cursor={{ fill: '#f8fafc' }} />
                        <Legend iconType="square" wrapperStyle={{ fontSize: '11px', fontWeight: 600 }} />
                        <Bar name="New Story Points" dataKey="newSP" stackId="a" fill={COLORS.completed} barSize={32}>
                           <LabelList dataKey="newSP" position="center" fill="#fff" fontSize={10} fontWeight="bold" />
                        </Bar>
                        <Bar name="Carryover" dataKey="carryoverSP" stackId="a" fill={COLORS.carryover} radius={[6, 6, 0, 0]} barSize={32}>
                           <LabelList dataKey="carryoverSP" position="top" fill={COLORS.carryover} fontSize={10} fontWeight="bold" offset={10} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm relative">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h3 className="text-xl font-bold text-slate-900">Scope Dynamics</h3>
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">INTRA-SPRINT ADJUSTMENTS</p>
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-black text-amber-500">{metrics.avgScopeVariance.toFixed(1)}%</p>
                      <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest">AVG VARIANCE</p>
                    </div>
                  </div>
                  <div className="h-[350px] mt-6">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 35, right: 30, left: 10, bottom: 20 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="sprintName" axisLine={false} tickLine={false} tick={{fontSize: 12, fill: '#94a3b8'}} dy={10} />
                        <YAxis axisLine={false} tickLine={false} tick={{fontSize: 11, fill: '#94a3b8'}} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} />
                        <Tooltip 
                          cursor={{ fill: '#f8fafc' }} 
                          contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 20px 25px -5px rgb(0 0 0 / 0.1)' }}
                        />
                        <Legend 
                          verticalAlign="bottom" 
                          iconType="circle" 
                          wrapperStyle={{ paddingTop: '30px', fontSize: '13px', color: '#64748b' }} 
                        />
                        <Bar name="Initial Commitment" dataKey="committedSP" fill={COLORS.committed} radius={[6, 6, 0, 0]} barSize={18}>
                          <LabelList dataKey="committedSP" position="top" fill="#94a3b8" fontSize={9} fontWeight="bold" offset={5} />
                        </Bar>
                        <Bar name="Scope Increase" dataKey="scopeIncreaseSP" fill={COLORS.increase} radius={[6, 6, 0, 0]} barSize={18}>
                          <LabelList dataKey="scopeIncreaseSP" position="top" fill="#10b981" fontSize={9} fontWeight="bold" offset={5} />
                        </Bar>
                        <Bar name="Scope Decrease" dataKey="scopeDecreaseSP" fill={COLORS.decrease} radius={[6, 6, 0, 0]} barSize={18}>
                          <LabelList dataKey="scopeDecreaseSP" position="top" fill="#ef4444" fontSize={9} fontWeight="bold" offset={5} />
                        </Bar>
                        <Bar name="Final Commitment" dataKey="finalCommitment" fill={COLORS.final} radius={[6, 6, 0, 0]} barSize={18}>
                          <LabelList dataKey="finalCommitment" position="top" fill="#3b82f6" fontSize={9} fontWeight="bold" offset={5} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                 <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm">
                    <h3 className="text-lg font-bold text-slate-800 mb-10 px-2">Operational Efficiency (Flow)</h3>
                    <div className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 25, right: 30, left: 10, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                          <XAxis dataKey="sprintName" tick={{fontSize: 11, fill: '#64748b'}} />
                          <YAxis tick={{fontSize: 11, fill: '#64748b'}} domain={[0, (dataMax: number) => Math.ceil(dataMax * 1.15)]} />
                          <Tooltip />
                          <Legend />
                          <Line name="Lead Time" dataKey="averageLeadTimeDays" stroke={COLORS.lead} strokeWidth={3}>
                             <LabelList dataKey="averageLeadTimeDays" position="top" fill={COLORS.lead} fontSize={10} fontWeight="bold" formatter={(val: number) => val.toFixed(1)} offset={10} />
                          </Line>
                          <Line name="Cycle Time" dataKey="averageCycleTimeDays" stroke={COLORS.cycle} strokeWidth={3}>
                             <LabelList dataKey="averageCycleTimeDays" position="top" fill={COLORS.cycle} fontSize={10} fontWeight="bold" formatter={(val: number) => val.toFixed(1)} offset={10} />
                          </Line>
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                 </div>
                 <div className="bg-white p-8 rounded-3xl border border-slate-200 shadow-sm flex flex-col items-center">
                    <h3 className="text-lg font-bold text-slate-800 mb-6 self-start px-2">Strategic Allocation</h3>
                    <div className="flex-grow flex items-center justify-center w-full">
                      <ResponsiveContainer width="100%" height={260}>
                        <PieChart>
                          <Pie 
                            data={[
                              { name: 'Project Work', value: chartData.reduce((a,b) => a + b.projectWorkSP, 0) },
                              { name: 'Support Work', value: chartData.reduce((a,b) => a + b.nonProjectWorkSP, 0) },
                              { name: 'Unmapped Work', value: chartData.reduce((a,b) => a + (b.unmappedWorkSP || 0), 0) }
                            ]} 
                            cx="50%" cy="50%" innerRadius={70} outerRadius={95} paddingAngle={5} dataKey="value"
                            label={({name, value}) => `${name}: ${value}`}
                          >
                            <Cell fill={COLORS.project} />
                            <Cell fill={COLORS.nonProject} />
                            <Cell fill={COLORS.unmapped} />
                          </Pie>
                          <Tooltip />
                          <Legend verticalAlign="bottom" />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                 </div>
              </div>
            </div>
          )}

          {activeView === 'analysis' && (
            <div className="flex flex-col h-full animate-in fade-in slide-in-from-bottom-4 duration-500 overflow-hidden space-y-8">
              <div className="bg-indigo-900 p-10 rounded-[2.5rem] text-white flex flex-col md:flex-row items-center justify-between gap-8 shadow-2xl shadow-indigo-200">
                <div className="max-w-2xl">
                  <h2 className="text-3xl font-black mb-4">AI-Driven Portfolio Intelligence</h2>
                  <p className="text-indigo-200 text-sm leading-relaxed">Leverage Google Gemini 3 Flash to synthesize cross-team sprint patterns, predict delivery risks, and receive strategic recommendations for the {selectedTeam} horizon.</p>
                </div>
                <button 
                  onClick={handleGenerateInsights}
                  disabled={loadingInsights}
                  className="px-12 py-5 bg-white text-indigo-900 font-black rounded-2xl hover:bg-indigo-50 active:scale-95 transition-all shadow-xl disabled:opacity-50 flex items-center gap-3 whitespace-nowrap"
                >
                  {loadingInsights ? (
                    <>
                      <div className="w-5 h-5 border-4 border-indigo-900/20 border-t-indigo-900 rounded-full animate-spin"></div>
                      Processing...
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                      {genError ? 'Retry Generation' : 'Generate AI Report'}
                    </>
                  )}
                </button>
              </div>

              {genError && (
                <div className="p-6 bg-rose-50 border border-rose-100 rounded-[2rem] flex items-center gap-4 text-rose-700 animate-in fade-in zoom-in-95">
                  <div className="w-12 h-12 bg-rose-100 rounded-full flex items-center justify-center text-xl">⚠️</div>
                  <div className="flex-grow">
                    <p className="font-black uppercase tracking-widest text-[10px] mb-1">Portfolio Error</p>
                    <p className="text-sm font-bold">{genError}</p>
                  </div>
                  <button onClick={handleGenerateInsights} className="px-6 py-2 bg-rose-600 text-white text-xs font-black rounded-xl hover:bg-rose-700 transition-all">Try Again</button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 flex-grow pb-10">
                <InsightSection title={`Data Insights`} insights={analysis.dataInsights} loading={loadingInsights} icon={<span className="text-indigo-600">📊</span>} />
                <InsightSection title={`Predictive Analytics on the Data Set`} insights={analysis.predictiveInsights} loading={loadingInsights} icon={<span className="text-purple-600">🔮</span>} />
              </div>
            </div>
          )}

          {activeView === 'sources' && (
            <div className="space-y-10 animate-in fade-in duration-500">
              <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-xl">
                 <div className="flex justify-between items-start mb-8">
                    <h2 className="text-2xl font-black text-slate-900">Agile Intake Workspace</h2>
                    <div className="flex gap-4">
                      <button onClick={() => fileInputRef.current?.click()} className="px-8 py-3 bg-indigo-600 text-white font-black rounded-xl hover:bg-indigo-700 shadow-lg text-sm">Add New Sources</button>
                      <input type="file" multiple ref={fileInputRef} onChange={handleFileUpload} className="hidden" accept=".xlsx,.xls,.csv" />
                    </div>
                 </div>
                 {stagedFiles.length > 0 && (
                   <div className="grid grid-cols-1 lg:grid-cols-3 gap-10 pt-10 border-t border-slate-100">
                     <div className="lg:col-span-1 space-y-4">
                       <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Staged Assets</h3>
                       <div className="space-y-2">
                         {stagedFiles.map(f => (
                           <div key={f.id} className="p-3 bg-slate-50 border border-slate-100 rounded-xl text-xs font-bold flex justify-between items-center">
                             <span className="truncate max-w-[150px]">{f.name}</span>
                             <button onClick={() => setStagedFiles(prev => prev.filter(file => file.id !== f.id))} className="text-rose-500 hover:bg-rose-100 p-1 rounded-lg">✕</button>
                           </div>
                         ))}
                       </div>
                     </div>
                     <div className="lg:col-span-2 space-y-6">
                        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Intake Mapping</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-6 bg-slate-50/50 rounded-[2rem] border border-slate-100">
                           {SPRINT_DATA_FIELDS.map(f => (
                             <div key={f.key}>
                               <label className="text-[10px] font-black text-indigo-600 uppercase mb-1 block">{f.label}</label>
                               <select 
                                 value={fieldMappings[f.key] || ''} 
                                 onChange={(e) => handleMappingChange(f.key, e.target.value)}
                                 className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold"
                               >
                                 <option value="">Select Column...</option>
                                 {Array.from(new Set(stagedFiles.flatMap(file => file.headers))).map(h => <option key={h} value={h}>{h}</option>)}
                               </select>
                             </div>
                           ))}
                        </div>
                        <button onClick={commitIntake} className="w-full py-4 bg-indigo-600 text-white font-black rounded-2xl shadow-xl shadow-indigo-100">Commit & Merge to Portfolio</button>
                     </div>
                   </div>
                 )}
              </div>
            </div>
          )}

          {activeView === 'rows' && (
            <div className="space-y-6 animate-in fade-in duration-500">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center bg-white p-4 rounded-2xl border border-slate-200 shadow-sm gap-4">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex bg-slate-100 p-1 rounded-xl shrink-0">
                    <button 
                      onClick={() => setRowsViewMode('aggregated')}
                      className={`px-6 py-2 text-xs font-black rounded-lg transition-all ${rowsViewMode === 'aggregated' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Aggregated Summary
                    </button>
                    <button 
                      onClick={() => setRowsViewMode('detailed')}
                      className={`px-6 py-2 text-xs font-black rounded-lg transition-all ${rowsViewMode === 'detailed' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Detailed Ledger
                    </button>
                  </div>
                  
                  {selectedIds.size > 0 && (
                    <button 
                      onClick={() => setDeleteConfirmTarget({ type: 'bulk', data: new Set(selectedIds) })}
                      className="flex items-center gap-2 px-6 py-2.5 bg-rose-600 text-white text-xs font-black rounded-xl hover:bg-rose-700 shadow-lg shadow-rose-200 animate-in zoom-in-95"
                    >
                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                      Delete Selected ({selectedIds.size})
                    </button>
                  )}
                </div>
                
                <p className="text-xs text-slate-400 font-bold">
                  {rowsViewMode === 'aggregated' ? 'Select sprint names to delete all associated team data' : 'Select individual team records for bulk management'}
                </p>
              </div>

              <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
                 <div className="overflow-auto max-h-[700px]">
                    <table className="w-full text-left table-auto border-collapse">
                      <thead className="sticky top-0 bg-white shadow-sm z-10">
                        <tr>
                          <th className="px-6 py-5 border-b-2 bg-slate-50 border-slate-200 w-12 text-center">
                            <input 
                              type="checkbox" 
                              checked={currentViewData.length > 0 && selectedIds.size === currentViewData.length}
                              onChange={toggleSelectAll}
                              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                            />
                          </th>
                          {SPRINT_DATA_FIELDS.map(f => (
                            <th key={f.key} className={`px-4 py-5 text-[9px] font-black uppercase tracking-widest border-b-2 ${getHeaderStyles(f.key)}`}>
                              {f.label}
                            </th>
                          ))}
                          <th className="px-6 py-5 border-b-2 bg-slate-50 border-slate-200 text-[9px] font-black uppercase tracking-widest text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                         {currentViewData.map((row, i) => {
                           const rowKey = rowsViewMode === 'aggregated' ? row.sprintName : row.sprintId;
                           const isSelected = selectedIds.has(rowKey);

                           return (
                             <tr 
                               key={rowKey} 
                               className={`transition-colors group ${isSelected ? 'bg-indigo-50/50' : 'hover:bg-slate-50/80'}`}
                             >
                               <td className="px-6 py-3 text-center">
                                 <input 
                                   type="checkbox" 
                                   checked={isSelected}
                                   onChange={() => toggleSelectRow(rowKey)}
                                   className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                                 />
                               </td>
                               {SPRINT_DATA_FIELDS.map(f => {
                                 const isEditing = rowsViewMode === 'detailed' && editingCell?.id === row.sprintId && editingCell?.field === f.key;
                                 const isFixed = ['sprintName', 'teamName'].includes(f.key);

                                 return (
                                   <td 
                                     key={f.key} 
                                     className={`px-4 py-3 whitespace-nowrap text-[11px] font-medium text-slate-600 ${rowsViewMode === 'detailed' && !isFixed ? 'cursor-pointer hover:text-indigo-600 underline decoration-dotted' : ''} ${isEditing ? 'bg-indigo-50 ring-2 ring-inset ring-indigo-500' : ''}`}
                                     onClick={() => rowsViewMode === 'detailed' && !isFixed && startEditing(row.sprintId, f.key, row[f.key])}
                                   >
                                     {isEditing ? (
                                       <input 
                                         autoFocus
                                         type="text"
                                         value={editValue}
                                         onChange={(e) => setEditValue(e.target.value)}
                                         onBlur={saveEdit}
                                         onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                                         className="w-full bg-transparent border-none outline-none text-indigo-700 font-black p-0 m-0"
                                       />
                                     ) : (
                                       typeof row[f.key] === 'number' 
                                         ? (row[f.key] as number).toFixed(f.key.includes('Days') ? 1 : 0)
                                         : String(row[f.key] || '')
                                     )}
                                   </td>
                                 );
                               })}
                               <td className="px-6 py-3 text-center whitespace-nowrap">
                                  <div className="flex items-center justify-center gap-2">
                                    <button 
                                      onClick={() => setViewDetailRow(row)}
                                      className="p-2 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                                      title="View Detailed Data"
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                                      </svg>
                                    </button>
                                    <button 
                                      onClick={() => setDeleteConfirmTarget({ type: 'single', data: row })}
                                      className="p-2 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                                      title="Delete Record"
                                    >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                      </svg>
                                    </button>
                                  </div>
                               </td>
                             </tr>
                           );
                         })}
                         {currentViewData.length === 0 && (
                           <tr>
                             <td colSpan={SPRINT_DATA_FIELDS.length + 2} className="px-4 py-20 text-center text-slate-400 font-medium italic">No portfolio data available in the current horizon.</td>
                           </tr>
                         )}
                      </tbody>
                    </table>
                 </div>
              </div>
            </div>
          )}

          {activeView === 'utility' && (
            <div className="space-y-10 animate-in fade-in duration-500 pb-20">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <div className="bg-white p-8 rounded-[2rem] border border-slate-200 shadow-sm">
                  <h3 className="text-xl font-black text-slate-900 mb-6 flex items-center gap-3">
                    <span className="p-2 bg-indigo-50 rounded-xl">🎯</span> Portfolio Benchmarking
                  </h3>
                  <div className="space-y-8">
                    <div>
                      <label className="flex justify-between text-xs font-black text-slate-500 uppercase tracking-widest mb-3">
                        Target Completion Rate <span>{portfolioGoals.targetCompletionRate}%</span>
                      </label>
                      <input 
                        type="range" min="50" max="100" 
                        value={portfolioGoals.targetCompletionRate} 
                        onChange={(e) => setPortfolioGoals(p => ({ ...p, targetCompletionRate: parseInt(e.target.value) }))}
                        className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                      />
                    </div>
                    <div>
                      <label className="flex justify-between text-xs font-black text-slate-500 uppercase tracking-widest mb-3">
                        Max Lead Time Threshold <span>{portfolioGoals.targetMaxLeadTime} Days</span>
                      </label>
                      <input 
                        type="range" min="5" max="30" 
                        value={portfolioGoals.targetMaxLeadTime} 
                        onChange={(e) => setPortfolioGoals(p => ({ ...p, targetMaxLeadTime: parseInt(e.target.value) }))}
                        className="w-full h-1.5 bg-slate-100 rounded-lg appearance-none cursor-pointer accent-indigo-600"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-white p-8 rounded-[2rem] border border-slate-200 shadow-sm flex flex-col">
                  <h3 className="text-xl font-black text-slate-900 mb-6 flex items-center gap-3">
                    <span className="p-2 bg-emerald-50 rounded-xl">🧹</span> Data Management
                  </h3>
                  <div className="grid grid-cols-2 gap-4 flex-grow">
                    <button onClick={sanitizeTeamNames} className="p-5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-2xl text-left group">
                      <p className="font-bold text-slate-800 text-sm mb-1 group-hover:text-indigo-600">Normalize Master</p>
                      <p className="text-[10px] text-slate-400">Standardize team names and cleanup whitespace.</p>
                    </button>
                    <button onClick={exportMasterData} className="p-5 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 rounded-2xl text-left group">
                      <p className="font-bold text-indigo-700 text-sm mb-1 group-hover:text-indigo-900">Export Ledger</p>
                      <p className="text-[10px] text-indigo-400">Download the fully merged master XLSX report.</p>
                    </button>
                  </div>
                  <div className="mt-6 pt-6 border-t border-slate-100">
                    <div className="flex gap-3">
                       <select 
                        value={teamToDelete} 
                        onChange={(e) => setTeamToDelete(e.target.value)}
                        className="flex-grow bg-slate-50 border border-slate-200 rounded-xl px-4 text-xs font-bold outline-none"
                       >
                         <option value="">Select team to remove...</option>
                         {teams.filter(t => t !== 'All Teams').map(t => <option key={t} value={t}>{t}</option>)}
                       </select>
                       <button 
                        onClick={() => {
                          if (teamToDelete) {
                            if (confirm(`Remove all records for "${teamToDelete}"?`)) {
                              setSprintData(prev => prev.filter(s => s.teamName !== teamToDelete));
                              setTeamToDelete('');
                            }
                          }
                        }}
                        disabled={!teamToDelete}
                        className="px-6 py-3 bg-rose-50 text-rose-600 text-xs font-black rounded-xl hover:bg-rose-100 disabled:opacity-30 transition-all shrink-0"
                       >
                        Purge Team
                       </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white p-10 rounded-[2.5rem] border border-slate-200 shadow-sm">
                <div className="flex justify-between items-center mb-10">
                  <div>
                    <h3 className="text-xl font-black text-slate-900 flex items-center gap-3">
                      <span className="p-2 bg-rose-50 rounded-xl">🔬</span> Strategic Health Audit
                    </h3>
                    <p className="text-xs text-slate-400 mt-1">Real-time scan for portfolio anomalies and planning risks.</p>
                  </div>
                  <button onClick={runHealthCheck} className="px-10 py-4 bg-slate-900 text-white text-xs font-black rounded-2xl hover:bg-slate-800 shadow-xl shadow-slate-200">Execute Full Portfolio Scan</button>
                </div>
                <div className="space-y-4">
                  {healthAudit.length > 0 ? (
                    healthAudit.map((audit, i) => (
                      <div key={i} className={`p-6 rounded-2xl border flex items-center justify-between ${audit.severity === 'high' ? 'bg-rose-50 border-rose-100 animate-pulse' : 'bg-amber-50 border-amber-100'}`}>
                        <div className="flex items-center gap-4">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center text-lg ${audit.severity === 'high' ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-600'}`}>
                            {audit.severity === 'high' ? '⚠️' : 'ℹ️'}
                          </div>
                          <div>
                            <p className={`text-[10px] font-black uppercase tracking-widest ${audit.severity === 'high' ? 'text-rose-600' : 'text-amber-600'}`}>{audit.type}</p>
                            <p className="text-sm text-slate-800 font-bold">{audit.message}</p>
                          </div>
                        </div>
                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-4 py-2 bg-white rounded-lg border border-slate-100 shadow-sm">Review Required</span>
                      </div>
                    ))
                  ) : (
                    <div className="py-20 text-center text-slate-300 border-2 border-dashed border-slate-100 rounded-[2rem] bg-slate-50/50">
                      <p className="font-bold text-slate-400 mb-1">Audit Ready</p>
                      <p className="text-xs">Execute a scan to evaluate portfolio mapping health.</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-slate-900 p-12 rounded-[3rem] text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-rose-600/10 blur-[100px]"></div>
                <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-10">
                  <div className="max-w-xl">
                    <h3 className="text-2xl font-black mb-4">Master Workspace Purge</h3>
                    <p className="text-slate-400 leading-relaxed text-sm">Completely erase all active datasets, team history, and custom field mappings. This action resets the portfolio to zero state.</p>
                  </div>
                  <button 
                    onClick={() => setShowPurgeConfirm(true)} 
                    className="px-12 py-5 bg-rose-600 text-white text-xs font-black rounded-2xl hover:bg-rose-700 transition-all uppercase tracking-widest shadow-xl shadow-rose-900/40 active:scale-95"
                  >
                    Purge Global Workspace
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};

export default App;
