export type WorkspaceLead = {
  email: string;
  all_emails?: string[];
  score: number | null;
  status: string;
  category: string;
};

export type WorkspaceTask = { status: string };

export function summarizeWorkspace(
  leads: WorkspaceLead[],
  prospectCount: number,
  tasks: WorkspaceTask[],
) {
  return {
    totalLeads: leads.length,
    leadsWithEmail: leads.filter((lead) => Boolean(lead.email || lead.all_emails?.length)).length,
    goodLeads: leads.filter((lead) => lead.score !== null && lead.score >= 75).length,
    readyToSend: leads.filter((lead) => lead.status === "ready").length,
    prospects: prospectCount,
    tasksDone: tasks.filter((task) => task.status === "completed").length,
    tasksFailed: tasks.filter((task) =>
      task.status === "failed" || task.status === "timed_out" || task.status === "interrupted",
    ).length,
  };
}

export function countLeadsByCategory(leads: WorkspaceLead[]) {
  const counts = new Map<string, number>();
  for (const lead of leads) {
    const category = lead.category.trim().toLocaleLowerCase() || "other";
    counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  return Array.from(counts.entries()).sort(([left], [right]) => left.localeCompare(right));
}

export function distributeLeadScores(leads: WorkspaceLead[]) {
  const buckets = [
    { label: "0–24", count: 0 },
    { label: "25–49", count: 0 },
    { label: "50–74", count: 0 },
    { label: "75+", count: 0 },
  ];
  for (const lead of leads) {
    if (lead.score === null) continue;
    if (lead.score < 25) buckets[0].count += 1;
    else if (lead.score < 50) buckets[1].count += 1;
    else if (lead.score < 75) buckets[2].count += 1;
    else buckets[3].count += 1;
  }
  return buckets;
}
