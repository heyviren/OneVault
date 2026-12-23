const PAGES = { today: 'Today', calendar: 'Month', expenses: 'Expenses' } as const;
export type HomePage = keyof typeof PAGES;

export function DaySwitch({ page, onGo }: { page: HomePage; onGo: (p: HomePage) => void }) {
  return (
    <div className="segments day-switch">
      {(Object.keys(PAGES) as HomePage[]).map((p) => <button key={p} className={page === p ? 'active' : ''} aria-pressed={page === p} onClick={() => onGo(p)}>{PAGES[p]}</button>)}
    </div>
  );
}
