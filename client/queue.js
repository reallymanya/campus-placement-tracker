export function isSnoozed(action, now) {
  return Date.parse(action.snoozedUntil) > now;
}

export function groupTasks(actions, now) {
  const tomorrow = new Date(now);
  tomorrow.setHours(24, 0, 0, 0);
  const groups = { overdue: [], today: [], upcoming: [] };
  const scheduled = actions.map(row => {
    const due = Date.parse(row.nextAction.dueAt);
    const snoozed = isSnoozed(row.nextAction, now);
    return { row, due, snoozed, order: snoozed ? Date.parse(row.nextAction.snoozedUntil) : due };
  }).sort((left, right) => left.order - right.order);

  for (const { row, due, snoozed } of scheduled) {
    if (snoozed || due >= +tomorrow) groups.upcoming.push(row);
    else if (due < now) groups.overdue.push(row);
    else groups.today.push(row);
  }
  return groups;
}
