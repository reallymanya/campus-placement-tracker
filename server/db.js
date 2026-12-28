import { MongoClient } from 'mongodb';

export async function connect(uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
  name = process.env.MONGODB_DB || 'placement_tracker') {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 });
  try {
    await client.connect();
    const db = client.db(name);
    await db.command({ ping: 1 });
    const applications = db.collection('applications');
    await applications.createIndex({ 'demoKey': 1 }, { unique: true, sparse: true });
    return { client, db, applications };
  } catch (error) {
    await client.close();
    throw error;
  }
}
