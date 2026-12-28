import { connect } from './db.js';

const examples = [
  ['Frigga Cloud', 'Software Developer Intern', ['Applied', 'Assessment'], 'Submit MERN assessment', 1],
  ['Postman', 'Frontend Engineering Intern', ['Applied', 'Assessment', 'Interview'], 'Technical interview', 3],
  ['Razorpay', 'Backend Engineering Intern', ['Applied'], 'Complete application form', 5],
  ['BrowserStack', 'Software Engineering Intern', ['Applied', 'Interview', 'Offer'], null, null],
  ['Atlassian', 'Product Engineering Intern', ['Applied', 'Assessment'], 'Complete coding round', 8],
  ['Freshworks', 'Graduate Software Engineer', ['Applied']],
  ['CRED', 'Platform Engineering Intern', ['Applied', 'Rejected']],
  ['Chargebee', 'Software Developer Intern', ['Applied', 'Assessment', 'Interview'], 'Prepare project walkthrough', -1],
];

const { client, applications } = await connect();
try {
  const now = Date.now();
  for (const [index, [company, role, progress, title, offset]] of examples.entries()) {
    const demoKey = `demo-${index + 1}`;
    const createdAt = new Date(now - (index + 1) * 86400000);
    const dueAt = new Date(now + offset * 86400000);
    dueAt.setUTCMinutes(0, 0, 0);
    const history = progress.map((to, step) => ({
      from: progress[step - 1] ?? null, to, at: new Date(+createdAt + step * 3600000),
    }));
    await applications.updateOne({ demoKey }, { $setOnInsert: {
      demoKey, company, role, stage: progress.at(-1), history, revision: 0, createdAt,
      updatedAt: history.at(-1).at, nextAction: title ? { title, dueAt } : null, notes: '',
    } }, { upsert: true });
  }
  console.log('Demo applications are ready. Existing records were preserved.');
} finally {
  await client.close();
}
