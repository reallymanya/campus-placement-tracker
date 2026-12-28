export function editableDetails(row) {
  const date = row?.nextAction?.dueAt;
  const local = date ? new Date(date) : null;
  return {
    company: row?.company ?? '',
    role: row?.role ?? '',
    notes: row?.notes ?? '',
    nextAction: {
      title: row?.nextAction?.title ?? '',
      dueAt: local ? new Date(+local - local.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '',
    },
  };
}

export function changedDetails(baseline, draft, canSchedule) {
  const changes = {};
  for (const key of ['company', 'role', 'notes']) {
    if (draft[key].trim() !== baseline[key].trim()) changes[key] = draft[key];
  }
  const { title, dueAt } = draft.nextAction;
  if (canSchedule && (title.trim() !== baseline.nextAction.title.trim() || dueAt !== baseline.nextAction.dueAt)) {
    changes.nextAction = draft.nextAction;
  }
  return changes;
}
