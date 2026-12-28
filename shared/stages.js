export const stages = ['Applied', 'Assessment', 'Interview', 'Offer', 'Rejected'];
export const terminalStages = ['Offer', 'Rejected'];

export function nextStages(stage) {
  const index = stages.indexOf(stage);
  return index === -1 || terminalStages.includes(stage) ? [] : stages.slice(index + 1);
}
