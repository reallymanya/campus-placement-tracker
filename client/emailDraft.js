import { stages, terminalStages } from '../shared/stages.js';

function inferStage(value) {
  if (/\b(rejected|unsuccessful|not (?:be )?moving forward|not (?:been )?selected|unable to move forward)\b/i.test(value)) return 'Rejected';
  if (/\b(offer letter|job offer|pleased to offer|offer of employment)\b/i.test(value)) return 'Offer';
  if (/\b(interview|interviewing)\b/i.test(value)) return 'Interview';
  if (/\b(assessment|coding challenge|take.home|online test)\b/i.test(value)) return 'Assessment';
}

export function draftFromEmail({ subject = '', from = '', text = '' }) {
  const field = label => text.match(new RegExp(`^[ \\t]*(?:${label})[ \\t]*:[ \\t]*([^\\r\\n]+)`, 'im'))?.[1].trim() ?? '';
  const [headline, companySuffix] = subject.split(/\s+\|\s+/);
  const domain = from.match(/@([a-z0-9-]+)\.[a-z.]+\b/i)?.[1] ?? '';
  const company = field('company|employer|organisation|organization') || companySuffix?.trim()
    || (/^(gmail|outlook|hotmail|yahoo|icloud|linkedin|greenhouse|lever|workday|ashbyhq)$/i.test(domain) ? '' : domain);
  const role = field('role|position|job title')
    || headline.split(/\s+[–—-]\s+/).find(part => /\b(intern|engineer|developer|analyst|designer|associate|manager)\b/i.test(part))?.trim()
    || '';
  const status = field('stage|status');
  const stage = stages.find(value => value.toLowerCase() === status.toLowerCase())
    ?? inferStage(status) ?? inferStage(subject) ?? inferStage(text) ?? 'Applied';

  const deadline = field('deadline|due at|due');
  const explicitDeadline = deadline.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/i)?.[0];
  const calendarDay = explicitDeadline?.slice(0, 10);
  const day = calendarDay && new Date(`${calendarDay}T00:00:00Z`);
  const dueAt = day && Number.isFinite(+day) && day.toISOString().startsWith(calendarDay)
    && Number.isFinite(Date.parse(explicitDeadline)) ? explicitDeadline : '';
  const nextAction = dueAt && !terminalStages.includes(stage)
    ? { title: field('next action').slice(0, 100) || (stage === 'Assessment' ? 'Submit assessment' : stage === 'Interview' ? 'Attend interview' : 'Follow up'), dueAt }
    : null;
  return { company: company.slice(0, 80), role: role.slice(0, 100), stage, nextAction };
}

export function parsePastedEmail(value) {
  const normalized = value.replaceAll('\r\n', '\n').trim();
  const [headers] = normalized.split(/\n\s*\n/, 1);
  return {
    subject: headers.match(/^subject:[ \t]*(.+)$/im)?.[1] ?? '',
    from: headers.match(/^from:[ \t]*(.+)$/im)?.[1] ?? '',
    text: normalized,
  };
}

export function creationFromReview(draft) {
  const { company, role, stage, title, dueAt } = draft;
  if (!stages.includes(stage) || !company.trim() || !role.trim()) throw new Error('Enter a company and role and select a stage.');
  const body = { company: company.trim(), role: role.trim(), stage };
  if (terminalStages.includes(stage)) return body;
  if (Boolean(title.trim()) !== Boolean(dueAt)) throw new Error('Enter both a next action and a deadline, or clear both.');
  if (dueAt) {
    const date = new Date(dueAt);
    if (!Number.isFinite(+date)) throw new Error('Choose a valid deadline.');
    body.nextAction = { title: title.trim(), dueAt: date.toISOString() };
  }
  return body;
}
