
import React from 'react';

interface StatCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  icon?: React.ReactNode;
  trend?: 'up' | 'down' | 'neutral';
}

export const StatCard: React.FC<StatCardProps> = ({ label, value, subValue, icon, trend }) => {
  const getTrendColor = () => {
    if (trend === 'up') return 'text-emerald-600';
    if (trend === 'down') return 'text-rose-600';
    return 'text-slate-500';
  };

  return (
    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-slate-500">{label}</span>
        {icon && <div className="p-2 bg-slate-50 rounded-lg text-slate-600">{icon}</div>}
      </div>
      <div className="flex flex-col">
        <span className="text-2xl font-bold text-slate-900">{value}</span>
        {subValue && (
          <span className={`text-xs font-semibold mt-1 ${getTrendColor()}`}>
            {subValue}
          </span>
        )}
      </div>
    </div>
  );
};
