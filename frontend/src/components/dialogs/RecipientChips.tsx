/** Read-only chip row of the persisted recipient list. */
export function RecipientChips({ emails, empty }: { emails: string[]; empty: string }) {
  if (emails.length === 0) {
    return <p className="text-xs text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {emails.map((email) => (
        <span
          key={email}
          className="inline-flex h-7 max-w-full items-center rounded-md border border-border/60 bg-muted px-2 text-[13px] text-foreground"
        >
          <span className="truncate">{email}</span>
        </span>
      ))}
    </div>
  );
}
