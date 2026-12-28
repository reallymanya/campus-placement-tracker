import React from 'react';

export async function api(path, { body, ...options } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new Error('Could not connect to the tracker. Check the server and try again.');
  }
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload === null) {
    const error = new Error(payload?.error?.message || 'The tracker could not complete this request.');
    error.status = response.status;
    error.details = payload?.error?.details;
    throw error;
  }
  return payload;
}

export function isOverdue(date) {
  return Date.parse(date) < Date.now();
}

export function dateText(date, time = false) {
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric', month: 'short',
    ...(time ? { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' } : {}),
  }).format(new Date(date));
}

export function dueLabel(date) {
  return isOverdue(date) ? 'Overdue' : dateText(date);
}

export function sortActions(rows) {
  return rows.filter(row => row.nextAction)
    .sort((left, right) => Date.parse(left.nextAction.dueAt) - Date.parse(right.nextAction.dueAt));
}

export function StageBadge({ stage }) {
  return <span className={`stage stage-${stage.toLowerCase()}`}><i />{stage}</span>;
}
