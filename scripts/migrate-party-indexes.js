import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import {migratePartyIndexes} from "../service/party-recap.service.js";

try {
  await connectDB();
  await migratePartyIndexes();
  console.log("ListeningRoom and PartyRecap indexes ready");
} finally {
  await mongoose.disconnect();
}
