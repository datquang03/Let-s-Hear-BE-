import {initDatabases} from "./database-manager.js";
import mongoose from "mongoose";

let pendingConnection;

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) return initDatabases();

  const uri = process.env.MONGO_URI?.trim() || process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error("Thiếu biến môi trường MONGO_URI hoặc MONGODB_URI");
  }

  pendingConnection ??= mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
    .finally(() => { pendingConnection = undefined; });
  await pendingConnection;
  await initDatabases();
};

export default connectDB;
