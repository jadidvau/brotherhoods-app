export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-2.5"
        >
          <div className="h-4 w-2/5 rounded-lg skeleton" />
          <div className="h-3 w-4/5 rounded-lg skeleton" />
          <div className="h-3 w-1/3 rounded-lg skeleton" />
        </div>
      ))}
    </div>
  );
}
