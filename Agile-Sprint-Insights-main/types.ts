
export interface SprintData {
  sprintId: string;
  sprintName: string;
  teamName: string;
  committedStories: number;
  completedStories: number;
  committedSP: number; // This is scope at start of sprint
  finalCommittedSP: number; // This is scope at end of sprint
  completedSP: number;
  scopeIncreaseSP: number;
  scopeDecreaseSP: number;
  carryoverSP: number;
  newSP: number; // Explicit new work vs carryover
  averageLeadTimeDays: number;
  averageCycleTimeDays: number;
  projectWorkSP: number;
  nonProjectWorkSP: number;
  unmappedWorkSP: number;
  startDate: string;
  endDate: string;
}

export interface DashboardMetrics {
  totalSprints: number;
  avgCompletionRate: number;
  totalScopeChangeSP: number;
  avgScopeChangePercent: number;
  totalCarryoverSP: number;
  avgCarryoverPercent: number;
  avgLeadTime: number;
  avgCycleTime: number;
  overallWorkRatio: {
    project: number;
    nonProject: number;
  };
}

export interface AIInsight {
  title: string;
  observation: string;
  recommendation: string;
  priority: 'High' | 'Medium' | 'Low';
}

export interface AnalysisResponse {
  dataInsights: AIInsight[];
  predictiveInsights: AIInsight[];
}
