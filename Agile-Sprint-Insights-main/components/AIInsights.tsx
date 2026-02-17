
import React from 'react';
import { AIInsight } from '../types';

interface AIInsightsProps {
  title: string;
  insights: AIInsight[];
  loading: boolean;
  icon: React.ReactNode;
}

export const InsightSection: React.FC<AIInsightsProps> = ({ title, insights, loading, icon }) => {
  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm h-full">
        <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
          <span className="animate-pulse w-2 h-2 rounded-full bg-indigo-500"></span>
          {title}
        </h2>
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse space-y-2">
              <div className="h-4 bg-slate-200 rounded w-1/4"></div>
              <div className="h-3 bg-slate-100 rounded w-full"></div>
              <div className="h-3 bg-slate-100 rounded w-5/6"></div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm h-full flex flex-col">
      <h2 className="text-xl font-bold mb-6 text-slate-900 flex items-center gap-2">
        {icon}
        {title}
      </h2>
      <div className="space-y-6 overflow-y-auto flex-grow pr-2">
        {insights.map((insight, idx) => (
          <div key={idx} className="p-5 rounded-xl bg-slate-50 border border-slate-100 hover:border-slate-200 transition-colors">
            <div className="flex justify-between items-start mb-2">
              <h3 className="font-bold text-slate-800 text-lg leading-tight">{insight.title}</h3>
              <span className={`text-[10px] uppercase font-bold px-2 py-1 rounded-md shrink-0 ml-4 ${
                insight.priority === 'High' ? 'bg-rose-100 text-rose-700 border border-rose-200' : 
                insight.priority === 'Medium' ? 'bg-amber-100 text-amber-700 border border-amber-200' : 'bg-slate-200 text-slate-700 border border-slate-300'
              }`}>
                {insight.priority}
              </span>
            </div>
            <p className="text-sm text-slate-600 mb-4 font-medium leading-relaxed">{insight.observation}</p>
            <div className="text-sm bg-white p-4 rounded-lg border border-slate-200 text-slate-700 shadow-sm">
              <span className="font-bold text-indigo-600 flex items-center gap-1 mb-1">
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
                </svg>
                Team & Leadership Recommendation
              </span>
              {insight.recommendation}
            </div>
          </div>
        ))}
        {insights.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-slate-400">
            <svg className="w-12 h-12 mb-4 opacity-20" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <p className="font-medium">No insights available for this period.</p>
          </div>
        )}
      </div>
    </div>
  );
};
