import { MongoMemoryServer, MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";

let mongoServer: MongoMemoryServer | MongoMemoryReplSet;

jest.setTimeout(120_000); // 120 seconds timeout for CI to download MongoDB binary

beforeAll(async () => {
  mongoServer = expect.getState().testPath?.endsWith("patient-visits.test.ts")
    ? await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    : await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  await mongoose.connect(mongoUri);
  // Wait for the account/profile uniqueness guarantees used by concurrent requests.
  await Promise.all(
    ["User", "PatientProfile", "Appointment", "VisitMessage", "MobileSession"]
      .filter((name) => mongoose.modelNames().includes(name))
      .map((name) => mongoose.model(name).init()),
  );
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

afterEach(async () => {
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    const collection = collections[key];
    if (collection) {
      await collection.deleteMany({});
    }
  }
});
